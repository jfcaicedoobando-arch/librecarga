-- Auditoría R3: seguridad ACL/RLS en CRM, candados de embarque cerrado,
-- integridad de proformas/facturas/CxP/CxC/bancos/garantías/almacenaje y demoras.
-- Todas las definiciones parten del estado vivo de supabase/schema/baseline.sql.

-- ============================================================================
-- 1. C-1: _assert_facturapi_admin(p_org_id uuid) — tenant scope + service_role only
-- ============================================================================
CREATE OR REPLACE FUNCTION public._assert_facturapi_admin(p_org_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'no_auth' USING ERRCODE = '28000';
  END IF;
  IF p_org_id IS NULL
     OR p_org_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(p_org_id)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','contador']::public.app_role[],
       p_org_id
     ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._assert_facturapi_admin(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._assert_facturapi_admin(uuid) TO service_role;
--> statement-breakpoint

-- ============================================================================
-- 2. C-2: crm_tableros_leer & crm_reportes_leer — restringir a roles CRM/internos
-- ============================================================================
DROP POLICY IF EXISTS crm_tableros_leer ON public.crm_tableros;
--> statement-breakpoint
CREATE POLICY crm_tableros_leer ON public.crm_tableros
  FOR SELECT TO authenticated
  USING (
    organization_id = public.org_scope()
    AND public.has_any_role_in_org(
      (SELECT auth.uid()),
      ARRAY['admin','admin_org','super_admin','vendedor','gerente_comercial','gerente_operaciones']::public.app_role[],
      organization_id
    )
  );
--> statement-breakpoint
DROP POLICY IF EXISTS crm_reportes_leer ON public.crm_reportes;
--> statement-breakpoint
CREATE POLICY crm_reportes_leer ON public.crm_reportes
  FOR SELECT TO authenticated
  USING (
    organization_id = public.org_scope()
    AND public.has_any_role_in_org(
      (SELECT auth.uid()),
      ARRAY['admin','admin_org','super_admin','vendedor','gerente_comercial','gerente_operaciones']::public.app_role[],
      organization_id
    )
  );
--> statement-breakpoint

-- ============================================================================
-- 3. C-3: Candados de embarque cerrado — revisar OLD y NEW en orden determinista
-- ============================================================================
CREATE OR REPLACE FUNCTION public.tg_bloquear_financiero_embarque_cerrado() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row jsonb;
  v_embs uuid[] := ARRAY[]::uuid[];
  v_emb uuid;
  v_pf uuid;
  v_fac uuid;
  v_estado text;
  v_hay_cerrado boolean := false;
  v_prot text[] := ARRAY[
    'embarque_id','factura_id','proveedor_factura_id','concepto_costo_id',
    'cliente_id','proveedor_id','monto','monto_mxn','monto_aplicado_factura',
    'monto_declarado','total','total_detectado','subtotal','subtotal_detectado',
    'iva','ieps','retenciones','moneda','moneda_detectada','moneda_declarada',
    'tipo_cambio','tipo_cambio_usd','comision_mxn','pnl_base','deleted_at'
  ];
  v_col text;
BEGIN
  IF current_setting('app.bypass_cierre', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    v_row := to_jsonb(NEW);
    v_emb := NULLIF(v_row->>'embarque_id','')::uuid;
    IF v_emb IS NULL THEN
      v_pf := NULLIF(v_row->>'proveedor_factura_id','')::uuid;
      IF v_pf IS NOT NULL THEN
        SELECT pf.embarque_id INTO v_emb FROM public.proveedor_facturas pf WHERE pf.id = v_pf;
      ELSIF TG_TABLE_NAME = 'pagos_factura' THEN
        v_fac := NULLIF(v_row->>'factura_id','')::uuid;
        IF v_fac IS NOT NULL THEN
          SELECT f.embarque_id INTO v_emb FROM public.facturas f WHERE f.id = v_fac;
        END IF;
      END IF;
    END IF;
    IF v_emb IS NOT NULL THEN
      v_embs := array_append(v_embs, v_emb);
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    v_row := to_jsonb(OLD);
    v_emb := NULLIF(v_row->>'embarque_id','')::uuid;
    IF v_emb IS NULL THEN
      v_pf := NULLIF(v_row->>'proveedor_factura_id','')::uuid;
      IF v_pf IS NOT NULL THEN
        SELECT pf.embarque_id INTO v_emb FROM public.proveedor_facturas pf WHERE pf.id = v_pf;
      ELSIF TG_TABLE_NAME = 'pagos_factura' THEN
        v_fac := NULLIF(v_row->>'factura_id','')::uuid;
        IF v_fac IS NOT NULL THEN
          SELECT f.embarque_id INTO v_emb FROM public.facturas f WHERE f.id = v_fac;
        END IF;
      END IF;
    END IF;
    IF v_emb IS NOT NULL THEN
      v_embs := array_append(v_embs, v_emb);
    END IF;
  END IF;
  IF array_length(v_embs, 1) IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  FOR v_emb IN
    SELECT DISTINCT u FROM unnest(v_embs) AS u
     WHERE u IS NOT NULL
     ORDER BY u
  LOOP
    v_estado := public._assert_embarque_abierto_locked(v_emb);
    IF v_estado = 'Cerrado' THEN
      v_hay_cerrado := true;
    END IF;
  END LOOP;
  IF NOT v_hay_cerrado THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  -- Invariante previo (supabase/tests/cxp_pago_embarque_cerrado.sql): liquidar
  -- lo ya comprometido es legítimo después del cierre. Sólo se permite el ALTA
  -- del pago; borrarlo o cambiar sus importes/vínculos sigue bloqueado.
  IF TG_OP = 'INSERT' AND TG_TABLE_NAME IN ('pagos_factura','pagos_proveedor') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    FOREACH v_col IN ARRAY v_prot LOOP
      IF (to_jsonb(NEW) ? v_col)
         AND (to_jsonb(NEW)->v_col) IS DISTINCT FROM (to_jsonb(OLD)->v_col) THEN
        RAISE EXCEPTION 'LC_EMBARQUE_CERRADO: el embarque está cerrado; reábrelo para modificar % en %.', v_col, TG_TABLE_NAME
          USING ERRCODE = 'check_violation';
      END IF;
    END LOOP;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'LC_EMBARQUE_CERRADO: el embarque está cerrado; reábrelo antes de registrar o eliminar en %.', TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tg_bloquear_financiero_embarque_cerrado() FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION public.tg_bloquear_financiero_embarque_cerrado() TO service_role;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.tg_bloquear_si_embarque_cerrado() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_embs uuid[] := ARRAY[]::uuid[];
  v_emb_id uuid;
  v_estado text;
BEGIN
  IF current_setting('app.bypass_cierre', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF TG_OP IN ('INSERT','UPDATE') THEN
    v_emb_id := (row_to_json(NEW)->>'embarque_id')::uuid;
    IF v_emb_id IS NOT NULL THEN
      v_embs := array_append(v_embs, v_emb_id);
    END IF;
  END IF;
  IF TG_OP IN ('UPDATE','DELETE') THEN
    v_emb_id := (row_to_json(OLD)->>'embarque_id')::uuid;
    IF v_emb_id IS NOT NULL THEN
      v_embs := array_append(v_embs, v_emb_id);
    END IF;
  END IF;
  IF array_length(v_embs, 1) IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  FOR v_emb_id IN
    SELECT DISTINCT u FROM unnest(v_embs) AS u
     WHERE u IS NOT NULL
     ORDER BY u
  LOOP
    v_estado := public._assert_embarque_abierto_locked(v_emb_id);
    IF v_estado = 'Cerrado' THEN
      RAISE EXCEPTION 'Embarque cerrado: edición bloqueada (tabla %)', TG_TABLE_NAME
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN COALESCE(NEW, OLD);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.tg_bloquear_si_embarque_cerrado() FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION public.tg_bloquear_si_embarque_cerrado() TO authenticated;
--> statement-breakpoint
GRANT ALL ON FUNCTION public.tg_bloquear_si_embarque_cerrado() TO service_role;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.bloquear_conceptos_en_embarque_cerrado() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_embs uuid[] := ARRAY[]::uuid[];
  v_emb uuid;
  v_estado text;
  v_hay_cerrado boolean := false;
BEGIN
  IF current_setting('app.bypass_cierre', true) = 'on' THEN
    RETURN COALESCE(NEW, OLD);
  END IF;
  IF NEW.embarque_id IS NOT NULL THEN
    v_embs := array_append(v_embs, NEW.embarque_id);
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.embarque_id IS NOT NULL THEN
    v_embs := array_append(v_embs, OLD.embarque_id);
  END IF;
  FOR v_emb IN
    SELECT DISTINCT u FROM unnest(v_embs) AS u
     WHERE u IS NOT NULL
     ORDER BY u
  LOOP
    v_estado := public._assert_embarque_abierto_locked(v_emb);
    IF v_estado = 'Cerrado' THEN
      v_hay_cerrado := true;
    END IF;
  END LOOP;
  IF v_hay_cerrado THEN
    IF TG_OP = 'UPDATE'
       AND NEW.deleted_at IS NOT NULL
       AND OLD.deleted_at IS NULL
       AND NEW.embarque_id IS NOT DISTINCT FROM OLD.embarque_id THEN
      RETURN NEW;
    END IF;
    IF TG_TABLE_NAME = 'conceptos_venta' AND TG_OP = 'UPDATE' THEN
      IF current_setting('app.auditoria_backfill_legacy', true) = 'on'
         AND OLD.estado_facturacion = 'pendiente'
         AND NEW.estado_facturacion = 'facturado'
         AND (to_jsonb(NEW) - 'estado_facturacion') = (to_jsonb(OLD) - 'estado_facturacion') THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'No se pueden agregar ni modificar conceptos en un embarque Cerrado. Reabre el embarque antes de editar.'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.bloquear_conceptos_en_embarque_cerrado() FROM PUBLIC;
--> statement-breakpoint
GRANT ALL ON FUNCTION public.bloquear_conceptos_en_embarque_cerrado() TO authenticated;
--> statement-breakpoint
GRANT ALL ON FUNCTION public.bloquear_conceptos_en_embarque_cerrado() TO service_role;
--> statement-breakpoint

-- ============================================================================
-- 4. C-4: 8 tablas CRM — políticas explícitas por comando y guardia broker_id
-- ============================================================================
DROP POLICY IF EXISTS crm_empresas_org ON public.crm_empresas;
--> statement-breakpoint
DROP POLICY IF EXISTS crm_empresas_select ON public.crm_empresas;
--> statement-breakpoint
DROP POLICY IF EXISTS crm_empresas_insert ON public.crm_empresas;
--> statement-breakpoint
DROP POLICY IF EXISTS crm_empresas_update ON public.crm_empresas;
--> statement-breakpoint
DROP POLICY IF EXISTS crm_empresas_delete ON public.crm_empresas;
--> statement-breakpoint
CREATE POLICY crm_empresas_select ON public.crm_empresas
  FOR SELECT TO authenticated
  USING (
    organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact(
      (SELECT auth.uid()),
      ARRAY['super_admin','admin','admin_org','gerente_comercial','gerente_operaciones','vendedor','ejecutivo_pricing','operador','coordinador_logistico','customer_service','viewer','gerente_visor']::public.app_role[],
      organization_id
    )
  );
--> statement-breakpoint
CREATE POLICY crm_empresas_insert ON public.crm_empresas
  FOR INSERT TO authenticated
  WITH CHECK (
    organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact(
      (SELECT auth.uid()),
      ARRAY['super_admin','admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
      organization_id
    )
  );
--> statement-breakpoint
CREATE POLICY crm_empresas_update ON public.crm_empresas
  FOR UPDATE TO authenticated
  USING (
    organization_id = public.org_scope()
    AND (
      public.has_any_role_in_org_exact(
        (SELECT auth.uid()),
        ARRAY['super_admin','admin','admin_org','gerente_comercial']::public.app_role[],
        organization_id
      )
      OR (
        public.has_any_role_in_org_exact(
          (SELECT auth.uid()),
          ARRAY['vendedor']::public.app_role[],
          organization_id
        )
        AND created_by = (SELECT auth.uid())
      )
    )
  )
  WITH CHECK (
    organization_id = public.org_scope()
    AND (
      public.has_any_role_in_org_exact(
        (SELECT auth.uid()),
        ARRAY['super_admin','admin','admin_org','gerente_comercial']::public.app_role[],
        organization_id
      )
      OR (
        public.has_any_role_in_org_exact(
          (SELECT auth.uid()),
          ARRAY['vendedor']::public.app_role[],
          organization_id
        )
        AND created_by = (SELECT auth.uid())
      )
    )
  );
--> statement-breakpoint
CREATE POLICY crm_empresas_delete ON public.crm_empresas
  FOR DELETE TO authenticated
  USING (
    organization_id = public.org_scope()
    AND (
      public.has_any_role_in_org_exact(
        (SELECT auth.uid()),
        ARRAY['super_admin','admin','admin_org','gerente_comercial']::public.app_role[],
        organization_id
      )
      OR (
        public.has_any_role_in_org_exact(
          (SELECT auth.uid()),
          ARRAY['vendedor']::public.app_role[],
          organization_id
        )
        AND created_by = (SELECT auth.uid())
      )
    )
  );
--> statement-breakpoint

DO $$
DECLARE
  v_tabla text;
BEGIN
  FOREACH v_tabla IN ARRAY ARRAY[
    'crm_contactos',
    'crm_valores',
    'crm_empresa_contacto',
    'crm_oportunidad_empresa',
    'crm_oportunidad_contacto',
    'crm_actividad_empresa',
    'crm_actividad_contacto'
  ] LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tabla || '_org', v_tabla);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tabla || '_select', v_tabla);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tabla || '_insert', v_tabla);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tabla || '_update', v_tabla);
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', v_tabla || '_delete', v_tabla);
    EXECUTE format(
      $p$CREATE POLICY %I ON public.%I FOR SELECT TO authenticated
         USING (
           organization_id = public.org_scope()
           AND public.has_any_role_in_org_exact(
             (SELECT auth.uid()),
             ARRAY['super_admin','admin','admin_org','gerente_comercial','gerente_operaciones','vendedor','ejecutivo_pricing','operador','coordinador_logistico','customer_service','viewer','gerente_visor']::public.app_role[],
             organization_id
           )
         )$p$,
      v_tabla || '_select', v_tabla
    );
    EXECUTE format(
      $p$CREATE POLICY %I ON public.%I FOR INSERT TO authenticated
         WITH CHECK (
           organization_id = public.org_scope()
           AND public.has_any_role_in_org_exact(
             (SELECT auth.uid()),
             ARRAY['super_admin','admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
             organization_id
           )
         )$p$,
      v_tabla || '_insert', v_tabla
    );
    EXECUTE format(
      $p$CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated
         USING (
           organization_id = public.org_scope()
           AND public.has_any_role_in_org_exact(
             (SELECT auth.uid()),
             ARRAY['super_admin','admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
             organization_id
           )
         )
         WITH CHECK (
           organization_id = public.org_scope()
           AND public.has_any_role_in_org_exact(
             (SELECT auth.uid()),
             ARRAY['super_admin','admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
             organization_id
           )
         )$p$,
      v_tabla || '_update', v_tabla
    );
    EXECUTE format(
      $p$CREATE POLICY %I ON public.%I FOR DELETE TO authenticated
         USING (
           organization_id = public.org_scope()
           AND public.has_any_role_in_org_exact(
             (SELECT auth.uid()),
             ARRAY['super_admin','admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
             organization_id
           )
         )$p$,
      v_tabla || '_delete', v_tabla
    );
  END LOOP;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._crm_empresa_proteger_broker() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_role text := COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text);
BEGIN
  IF TG_OP = 'INSERT' AND NEW.broker_id IS NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.broker_id IS NOT DISTINCT FROM OLD.broker_id THEN
    RETURN NEW;
  END IF;
  IF COALESCE(current_setting('lc.crm_broker_assign', true), '') = '1' THEN
    RETURN NEW;
  END IF;
  IF v_role IN ('postgres','service_role','supabase_admin') THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NOT NULL
     AND NEW.organization_id = public.org_scope()
     AND public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','gerente_comercial']::public.app_role[],
       NEW.organization_id
     ) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'LC_CRM_BROKER_PROTEGIDO: sólo administración o gerencia comercial puede asignar o cambiar el broker de una empresa'
    USING ERRCODE = '42501';
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._crm_empresa_proteger_broker() FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._crm_empresa_proteger_broker() TO service_role;
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_crm_empresa_proteger_broker ON public.crm_empresas;
--> statement-breakpoint
CREATE TRIGGER trg_crm_empresa_proteger_broker
  BEFORE INSERT OR UPDATE OF broker_id ON public.crm_empresas
  FOR EACH ROW EXECUTE FUNCTION public._crm_empresa_proteger_broker();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.broker_alta_prospecto(p_broker_id uuid, p_empresa jsonb, p_contactos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
DECLARE
  v public.crm_brokers%ROWTYPE;
  v_nombre text := btrim(coalesce(p_empresa->>'nombre', ''));
  v_kam uuid; v_kam_email text; v_etapa uuid; v_lead uuid; v_emp uuid; v_op uuid; v_cont uuid; c jsonb;
  v_notas text;
  v_es_primero boolean := true;
BEGIN
  v := public._broker_actual(p_broker_id);
  IF length(v_nombre) < 2 THEN RAISE EXCEPTION 'LC_BROKER_NOMBRE_REQUERIDO'; END IF;
  IF jsonb_typeof(coalesce(p_contactos, '[]'::jsonb)) <> 'array' OR jsonb_array_length(coalesce(p_contactos, '[]'::jsonb)) = 0 THEN
    RAISE EXCEPTION 'LC_BROKER_CONTACTO_REQUERIDO';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('broker_alta:' || v.organization_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.crm_empresas WHERE organization_id = v.organization_id
              AND deleted_at IS NULL AND lower(btrim(nombre)) = lower(v_nombre)) THEN
    RAISE EXCEPTION 'LC_BROKER_EMPRESA_EXISTE';
  END IF;
  SELECT id INTO v_etapa FROM public.crm_etapas_pipeline
   WHERE organization_id = v.organization_id AND nombre = 'Prospecto' AND deleted_at IS NULL ORDER BY orden LIMIT 1;
  IF v_etapa IS NULL THEN RAISE EXCEPTION 'LC_CRM_ETAPA_PROSPECTO_FALTANTE'; END IF;
  SELECT om.user_id INTO v_kam FROM public.organization_members om
   WHERE om.organization_id = v.organization_id AND om.role::text = 'vendedor'
   ORDER BY (SELECT max(op.created_at) FROM public.crm_oportunidades op
               JOIN public.crm_leads l ON l.id = op.lead_id AND l.fuente::text = 'Broker'
              WHERE op.organization_id = v.organization_id AND op.vendedor_id = om.user_id) ASC NULLS FIRST,
            om.user_id
   LIMIT 1;
  IF v_kam IS NULL THEN RAISE EXCEPTION 'LC_BROKER_SIN_KAM'; END IF;
  SELECT email INTO v_kam_email FROM auth.users WHERE id = v_kam;
  v_notas := concat_ws(E'\n', 'Prospecto externo · Broker: ' || v.nombre,
    nullif('Transporte: ' || coalesce(p_empresa->>'transporte', ''), 'Transporte: '),
    nullif('Agente aduanal/transportista propio: ' || coalesce(p_empresa->>'agente_propio', ''), 'Agente aduanal/transportista propio: '),
    nullif(btrim(coalesce(p_empresa->>'notas', '')), ''));
  INSERT INTO public.crm_leads (organization_id, empresa, estado, fuente, vendedor_id, vendedor_email, created_by,
    pais, interes_modo, volumen, rutas, rfc, sector, origen, destino, incoterm, proveedor_actual, notas)
  VALUES (v.organization_id, v_nombre, 'Prospecto', 'Broker', v_kam, coalesce(v_kam_email, ''), auth.uid(),
    coalesce(p_empresa->>'pais', ''), coalesce(p_empresa->>'transporte', ''), p_empresa->>'volumen_usd',
    p_empresa->>'rutas', upper(coalesce(p_empresa->>'rfc', '')), p_empresa->>'sector', p_empresa->>'origen',
    p_empresa->>'destino', p_empresa->>'incoterm', p_empresa->>'proveedor_actual', v_notas)
  RETURNING id INTO v_lead;
  PERFORM set_config('lc.crm_broker_assign', '1', true);
  INSERT INTO public.crm_empresas (organization_id, nombre, lead_origen_id, estado_crm, broker_id, created_by)
  VALUES (v.organization_id, v_nombre, v_lead, 'Prospecto externo', v.id, auth.uid()) RETURNING id INTO v_emp;
  PERFORM set_config('lc.crm_broker_assign', '', true);
  INSERT INTO public.crm_oportunidades (organization_id, nombre, cliente_nombre, lead_id, etapa_id, vendedor_id,
    vendedor_email, created_by, origen, destino, incoterm, proveedor_actual, sector, rutas, volumen, modo, notas)
  VALUES (v.organization_id, v_nombre, v_nombre, v_lead, v_etapa, v_kam, coalesce(v_kam_email, ''), auth.uid(),
    coalesce(p_empresa->>'origen', ''), coalesce(p_empresa->>'destino', ''), p_empresa->>'incoterm',
    p_empresa->>'proveedor_actual', p_empresa->>'sector', p_empresa->>'rutas', p_empresa->>'volumen_usd',
    coalesce(p_empresa->>'transporte', ''), v_notas)
  RETURNING id INTO v_op;
  INSERT INTO public.crm_oportunidad_empresa (organization_id, oportunidad_id, empresa_id) VALUES (v.organization_id, v_op, v_emp);
  FOR c IN SELECT * FROM jsonb_array_elements(p_contactos) LOOP
    IF length(btrim(coalesce(c->>'nombre', ''))) = 0 THEN RAISE EXCEPTION 'LC_BROKER_CONTACTO_REQUERIDO'; END IF;
    INSERT INTO public.crm_contactos (organization_id, nombre, email, telefono, telefono_fijo, puesto, lead_origen_id, created_by)
    VALUES (v.organization_id, btrim(c->>'nombre'), nullif(btrim(coalesce(c->>'email', '')), ''),
      nullif(btrim(coalesce(c->>'movil', '')), ''), nullif(btrim(coalesce(c->>'fijo', '')), ''),
      nullif(btrim(coalesce(c->>'puesto', '')), ''), CASE WHEN v_es_primero THEN v_lead ELSE NULL END, auth.uid())
    RETURNING id INTO v_cont;
    v_es_primero := false;
    INSERT INTO public.crm_empresa_contacto (organization_id, empresa_id, contacto_id) VALUES (v.organization_id, v_emp, v_cont);
  END LOOP;
  INSERT INTO public.crm_valores (organization_id, propiedad_id, registro_id, valor_texto, valor_numero)
  SELECT v.organization_id, p.id, v_emp,
         CASE WHEN p.tipo = 'numero' THEN NULL ELSE x.val END,
         CASE WHEN p.tipo = 'numero' THEN x.val::numeric END
    FROM (VALUES ('pais', p_empresa->>'pais'), ('rfc', upper(p_empresa->>'rfc')), ('sector', p_empresa->>'sector'),
                 ('origen', p_empresa->>'origen'), ('destino', p_empresa->>'destino'), ('incoterm', p_empresa->>'incoterm'),
                 ('proveedor_actual', p_empresa->>'proveedor_actual'), ('rutas_principales', p_empresa->>'rutas'),
                 ('volumen_importacion_usd', replace(p_empresa->>'volumen_usd', ',', ''))) AS x(clave, val)
    JOIN public.crm_propiedades p ON p.objeto = 'empresa' AND p.clave = x.clave AND NOT p.archivada
   WHERE nullif(btrim(coalesce(x.val, '')), '') IS NOT NULL
     AND (p.tipo <> 'numero' OR x.val ~ '^[0-9]+(\.[0-9]+)?$')
  ON CONFLICT (propiedad_id, registro_id) DO NOTHING;
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  VALUES (v.organization_id, v_kam, 'broker_prospecto', 'Nuevo prospecto externo',
          v.nombre || ' registró la empresa ' || v_nombre || ' y te tocó por turno.', '/crm/oportunidades/' || v_op,
          'crm_oportunidad', v_op);
  RETURN jsonb_build_object('empresa_id', v_emp, 'oportunidad_id', v_op);
END $_$;
--> statement-breakpoint

-- ============================================================================
-- 5. SQL-H1: seed_presupuesto_categorias — caller real + tenant scope exacto
-- ============================================================================
CREATE OR REPLACE FUNCTION public.seed_presupuesto_categorias(p_organization_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_existing INTEGER;
  v_org uuid;
  v_mantenimiento boolean;
BEGIN
  v_mantenimiento := public.has_role(auth.uid(), 'super_admin'::app_role)
     OR COALESCE(auth.role()::text, '') = 'service_role'
     OR COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text)
        IN ('postgres', 'service_role', 'supabase_admin');
  IF v_mantenimiento THEN
    v_org := p_organization_id;
  ELSE
    -- Guard de rol: espejo de presupuesto_categorias_admin_insert.
    IF NOT public.es_admin_catalogo(auth.uid()) THEN
      RAISE EXCEPTION 'LC_ROL_FORBIDDEN: solo un administrador puede sembrar las categorías de presupuesto'
        USING ERRCODE = '42501';
    END IF;
    v_org := public.org_scope();
    IF v_org IS NULL
       OR p_organization_id IS DISTINCT FROM v_org
       OR NOT public.rls_tenant_scope_ok(p_organization_id)
       OR NOT public.has_any_role_in_org_exact(
         auth.uid(),
         ARRAY['super_admin','admin','admin_org']::public.app_role[],
         p_organization_id
       ) THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: no puedes sembrar categorías de otra organización'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT COUNT(*) INTO v_existing
  FROM public.presupuesto_categorias
  WHERE organization_id = v_org;
  IF v_existing > 0 THEN RETURN; END IF;
  INSERT INTO public.presupuesto_categorias (organization_id, nombre, tipo_contable, orden, activa) VALUES
    (v_org, 'Costos directos de embarque (COGS)', 'CostoDirectoEmbarque', 10, true),
    (v_org, 'Gastos de administración',           'Administracion',        20, true),
    (v_org, 'Gastos de venta',                    'Venta',                 30, true);
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 6. SQL-H2: revertir_proforma_al_cancelar_sustitucion — factura_secundaria_id
-- ============================================================================
CREATE OR REPLACE FUNCTION public.revertir_proforma_al_cancelar_sustitucion(p_factura_id uuid) RETURNS uuid[]
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
  v_liberadas uuid[] := ARRAY[]::uuid[];
  v_facturas_vivas int;
  v_proforma_id_directa uuid;
  v_org uuid;
  v_estado public.estado_factura;
  v_deleted_at timestamptz;
  v_uid uuid := auth.uid();
  v_email text := COALESCE(auth.email(), '');
BEGIN
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_REQUERIDA: falta el identificador de la factura'
      USING ERRCODE = '22023';
  END IF;
  SELECT organization_id, proforma_id, estado, deleted_at
    INTO v_org, v_proforma_id_directa, v_estado, v_deleted_at
    FROM public.facturas
   WHERE id = p_factura_id
   FOR SHARE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_EXISTE: la factura no existe' USING ERRCODE = 'P0002';
  END IF;
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'LC_NO_AUTORIZADO: sesión requerida' USING ERRCODE = '42501';
    END IF;
    IF public.is_org_member(v_org) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización'
        USING ERRCODE = '42501';
    END IF;
    IF public.has_role(v_uid, 'super_admin'::public.app_role) IS NOT TRUE
       AND public.has_any_role_in_org(
             v_uid,
             ARRAY['admin','admin_org','contador','tesorero']::public.app_role[],
             v_org
           ) IS NOT TRUE THEN
      RAISE EXCEPTION 'LC_ROL_INSUFICIENTE: necesitas un rol financiero para liberar proformas'
        USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_estado NOT IN ('Cancelada'::public.estado_factura, 'Sustituida'::public.estado_factura)
     AND v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'LC_FACTURA_NO_CANCELADA: sólo se pueden liberar proformas de facturas canceladas, sustituidas o eliminadas'
      USING ERRCODE = '23514';
  END IF;
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_ids
    FROM public.proformas
   WHERE (factura_id = p_factura_id OR factura_secundaria_id = p_factura_id)
     AND organization_id = v_org;
  IF v_proforma_id_directa IS NOT NULL THEN
    v_ids := array_append(v_ids, v_proforma_id_directa);
  END IF;
  v_ids := v_ids || COALESCE(
    (SELECT array_agg(DISTINCT proforma_id_origen)
       FROM public.conceptos_factura
      WHERE factura_id = p_factura_id
        AND deleted_at IS NULL
        AND proforma_id_origen IS NOT NULL),
    ARRAY[]::uuid[]
  );
  v_ids := array(
    SELECT DISTINCT x FROM unnest(v_ids) AS x WHERE x IS NOT NULL ORDER BY x
  );
  IF array_length(v_ids, 1) IS NULL THEN
    RETURN v_liberadas;
  END IF;
  PERFORM id
    FROM public.proformas
   WHERE id = ANY(v_ids)
     AND organization_id = v_org
   ORDER BY id
   FOR UPDATE;
  FOREACH v_id IN ARRAY v_ids LOOP
    SELECT count(*) INTO v_facturas_vivas
    FROM public.facturas f
    WHERE f.deleted_at IS NULL
      AND f.estado NOT IN ('Cancelada','Sustituida')
      AND f.id <> p_factura_id
      AND (
        f.proforma_id = v_id
        OR EXISTS (
          SELECT 1 FROM public.proformas p
           WHERE p.id = v_id
             AND f.id IN (p.factura_id, p.factura_secundaria_id)
        )
        OR EXISTS (
          SELECT 1 FROM public.conceptos_factura cf
           WHERE cf.factura_id = f.id
             AND cf.deleted_at IS NULL
             AND cf.proforma_id_origen = v_id
        )
      );
    IF v_facturas_vivas = 0 THEN
      UPDATE public.proformas
         SET factura_id            = NULL,
             factura_secundaria_id = NULL,
             estado_proforma       = 'pendiente',
             fecha_facturacion     = NULL,
             updated_at            = now()
       WHERE id = v_id
         AND organization_id = v_org
         AND estado_proforma = 'facturada';
      IF FOUND THEN
        v_liberadas := array_append(v_liberadas, v_id);
        INSERT INTO public.bitacora_actividad (
          organization_id, usuario_id, usuario_email,
          accion, modulo, entidad_id, entidad_nombre, detalles
        ) VALUES (
          v_org, COALESCE(v_uid, '00000000-0000-0000-0000-000000000000'::uuid), v_email,
          'revertir_proforma_cancelacion_sustitucion', 'facturacion',
          v_id, NULL,
          jsonb_build_object('factura_id', p_factura_id)
        );
      END IF;
    ELSE
      UPDATE public.proformas
         SET factura_id            = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
             factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END,
             updated_at            = now()
       WHERE id = v_id
         AND organization_id = v_org
         AND (factura_id = p_factura_id OR factura_secundaria_id = p_factura_id);
    END IF;
  END LOOP;
  RETURN v_liberadas;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 7. SQL-H3: 6 RPCs hermanas de embarque_facturas_entrantes (paridad con rechazar)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.actualizar_datos_entrante(p_documento_id uuid, p_proveedor_id uuid, p_monto_declarado numeric, p_moneda_declarada text, p_nota text, p_sin_costo_capturado boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_filas int;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para editar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin','operador']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para editar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  IF p_proveedor_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.proveedores p
     WHERE p.id = p_proveedor_id
       AND p.organization_id = v_doc.organization_id
       AND p.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: proveedor no disponible en esta organización' USING ERRCODE = '42501';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET proveedor_id = COALESCE(p_proveedor_id, proveedor_id),
         monto_declarado = p_monto_declarado,
         moneda_declarada = CASE
           WHEN p_monto_declarado IS NULL THEN NULL
           ELSE COALESCE(NULLIF(btrim(p_moneda_declarada), ''), 'MXN')
         END,
         nota = NULLIF(btrim(COALESCE(p_nota, '')), ''),
         sin_costo_capturado = COALESCE(p_sin_costo_capturado, false)
   WHERE id = p_documento_id
     AND deleted_at IS NULL
     AND estado = 'por_capturar';
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas = 0 THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: sólo se pueden corregir documentos por capturar';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.reemplazar_conceptos_entrante(p_documento_id uuid, p_conceptos jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_insertados int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para editar conceptos de facturas entrantes' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin','operador']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para editar conceptos de facturas entrantes' USING ERRCODE = '42501';
  END IF;
  IF v_doc.estado <> 'por_capturar' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: sólo se pueden corregir documentos por capturar';
  END IF;
  DELETE FROM public.embarque_facturas_entrantes_conceptos WHERE entrante_id = p_documento_id;
  INSERT INTO public.embarque_facturas_entrantes_conceptos
    (entrante_id, concepto_costo_id, organization_id, monto_sugerido)
  SELECT p_documento_id,
         (x->>'conceptoId')::uuid,
         v_doc.organization_id,
         NULLIF(x->>'monto', '')::numeric
    FROM jsonb_array_elements(COALESCE(p_conceptos, '[]'::jsonb)) AS x
   WHERE EXISTS (
     SELECT 1 FROM public.conceptos_costo cc
      WHERE cc.id = (x->>'conceptoId')::uuid
        AND cc.embarque_id = v_doc.embarque_id
        AND cc.organization_id = v_doc.organization_id
        AND cc.deleted_at IS NULL
   )
  ON CONFLICT (entrante_id, concepto_costo_id) DO NOTHING;
  GET DIAGNOSTICS v_insertados = ROW_COUNT;
  RETURN v_insertados;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.capturar_factura_entrante(p_documento_id uuid, p_factura_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_fac_org uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para capturar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para capturar facturas entrantes' USING ERRCODE = '42501';
  END IF;
  IF v_doc.estado = 'capturada' AND v_doc.proveedor_factura_id = p_factura_id THEN
    RETURN;
  END IF;
  IF v_doc.estado = 'capturada' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento ya está vinculado a otra factura de proveedor';
  END IF;
  IF v_doc.estado = 'rechazada' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento fue rechazado; solicita que se vuelva a subir';
  END IF;
  IF v_doc.estado <> 'por_capturar' THEN
    RAISE EXCEPTION 'LC_ESTADO_INVALIDO: el documento no está disponible para captura';
  END IF;
  SELECT organization_id INTO v_fac_org
    FROM public.proveedor_facturas
   WHERE id = p_factura_id
     AND deleted_at IS NULL;
  IF v_fac_org IS NULL THEN RAISE EXCEPTION 'LC_NOT_FOUND: factura de proveedor no encontrada'; END IF;
  IF v_fac_org <> v_doc.organization_id THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET estado = 'capturada',
         proveedor_factura_id = p_factura_id,
         capturado_por = auth.uid()
   WHERE id = p_documento_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.reactivar_factura_entrante(p_documento_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_filas int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_ENTRANTE_REACTIVAR_FORBIDDEN: sin permiso para devolver documentos al buzón' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['operador','contador','auxiliar_contable','admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_ENTRANTE_REACTIVAR_FORBIDDEN: sin permiso para devolver documentos al buzón' USING ERRCODE = '42501';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET estado = 'por_capturar',
         rechazo_motivo = NULL,
         capturado_por = NULL
   WHERE id = p_documento_id
     AND deleted_at IS NULL
     AND estado = 'rechazada'
     AND proveedor_factura_id IS NULL;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas = 0 THEN
    RAISE EXCEPTION 'LC_ENTRANTE_REACTIVAR_ESTADO: sólo un documento rechazado y sin factura vinculada puede volver a por capturar';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.retirar_factura_entrante(p_documento_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_es_admin boolean;
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_filas int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sin permiso para retirar documentos del buzón' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_NOT_FOUND: documento no encontrado'; END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: documento de otra organización' USING ERRCODE = '42501';
  END IF;
  v_es_admin := public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  );
  IF NOT v_es_admin
     AND NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['operador','contador','auxiliar_contable']::public.app_role[],
       v_doc.organization_id
     ) THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sin permiso para retirar documentos del buzón' USING ERRCODE = '42501';
  END IF;
  IF NOT v_es_admin AND v_doc.subido_por IS DISTINCT FROM auth.uid()
     AND v_doc.estado = 'por_capturar' THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_FORBIDDEN: sólo quien subió el archivo o un administrador puede retirarlo' USING ERRCODE = '42501';
  END IF;
  UPDATE public.embarque_facturas_entrantes
     SET deleted_at = now()
   WHERE id = p_documento_id
     AND deleted_at IS NULL
     AND estado IN ('por_capturar', 'rechazada')
     AND proveedor_factura_id IS NULL;
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  IF v_filas = 0 THEN
    RAISE EXCEPTION 'LC_ENTRANTE_RETIRO_CAPTURADA: el documento ya fue capturado como factura de proveedor';
  END IF;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.validar_captura_entrante(p_documento_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.org_scope();
  v_doc public.embarque_facturas_entrantes%ROWTYPE;
  v_motivos text[] := ARRAY[]::text[];
  v_dup jsonb := NULL;
  v_proveedor jsonb := NULL;
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'LC_FORBIDDEN',
      'motivos', to_jsonb(ARRAY['Tu rol no puede capturar facturas de proveedor.']));
  END IF;
  SELECT * INTO v_doc FROM public.embarque_facturas_entrantes
   WHERE id = p_documento_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'LC_NOT_FOUND',
      'motivos', to_jsonb(ARRAY['El documento ya no existe en el buzón.']));
  END IF;
  IF v_doc.organization_id IS DISTINCT FROM v_caller_org
     OR NOT public.rls_tenant_scope_ok(v_doc.organization_id) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'LC_FORBIDDEN',
      'motivos', to_jsonb(ARRAY['El documento pertenece a otra organización.']));
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['contador','auxiliar_contable','admin','admin_org','super_admin']::public.app_role[],
    v_doc.organization_id
  ) THEN
    RETURN jsonb_build_object('ok', false, 'codigo', 'LC_FORBIDDEN',
      'motivos', to_jsonb(ARRAY['Tu rol no puede capturar facturas de proveedor.']));
  END IF;
  IF v_doc.estado <> 'por_capturar' THEN
    v_motivos := v_motivos || format('El documento ya fue %s.', v_doc.estado);
  END IF;
  IF v_doc.uuid_fiscal IS NOT NULL THEN
    SELECT jsonb_build_object(
             'id', f.id, 'folio_interno', f.folio_interno,
             'folio_proveedor', f.folio_proveedor, 'proveedor_nombre', f.proveedor_nombre,
             'estado', f.estado)
      INTO v_dup
      FROM public.proveedor_facturas f
     WHERE upper(btrim(f.uuid_fiscal)) = upper(btrim(v_doc.uuid_fiscal))
       AND f.deleted_at IS NULL
       AND f.organization_id = v_doc.organization_id
     LIMIT 1;
    IF v_dup IS NOT NULL THEN
      v_motivos := v_motivos || 'Este CFDI ya está capturado en otra factura de proveedor.';
    END IF;
  END IF;
  IF v_doc.rfc_emisor IS NOT NULL THEN
    SELECT jsonb_build_object('id', p.id, 'nombre', p.nombre, 'rfc', p.rfc)
      INTO v_proveedor
      FROM public.proveedores p
     WHERE p.organization_id = v_doc.organization_id
       AND upper(btrim(p.rfc)) = upper(btrim(v_doc.rfc_emisor))
       AND p.deleted_at IS NULL
     LIMIT 1;
  END IF;
  IF v_doc.proveedor_id IS NOT NULL AND v_proveedor IS NULL THEN
    SELECT jsonb_build_object('id', p.id, 'nombre', p.nombre, 'rfc', p.rfc)
      INTO v_proveedor
      FROM public.proveedores p
     WHERE p.id = v_doc.proveedor_id
       AND p.organization_id = v_doc.organization_id
       AND p.deleted_at IS NULL;
  END IF;
  RETURN jsonb_build_object(
    'ok', cardinality(v_motivos) = 0,
    'codigo', CASE WHEN cardinality(v_motivos) = 0 THEN 'OK' ELSE 'LC_VALIDACION' END,
    'motivos', to_jsonb(v_motivos),
    'documento', jsonb_build_object(
      'id', v_doc.id,
      'embarque_id', v_doc.embarque_id,
      'estado', v_doc.estado,
      'uuid_fiscal', v_doc.uuid_fiscal,
      'rfc_emisor', v_doc.rfc_emisor,
      'folio_detectado', COALESCE(v_doc.folio_serie, v_doc.folio_detectado),
      'fecha_emision', v_doc.fecha_emision,
      'total_detectado', v_doc.total_detectado,
      'moneda_detectada', v_doc.moneda_detectada,
      'archivo_path', v_doc.archivo_path,
      'xml_path', v_doc.xml_path,
      'nombre_archivo', v_doc.nombre_archivo
    ),
    'proveedor', v_proveedor,
    'factura_duplicada', v_dup
  );
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 8. SQL-H4: liberar_claim_facturapi_huerfano & liberar_claim_rep_huerfano
-- ============================================================================
CREATE OR REPLACE FUNCTION public.liberar_claim_facturapi_huerfano(p_factura_id uuid, p_min_edad_minutos integer DEFAULT 5) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_liberado boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT organization_id INTO v_org
  FROM public.facturas
  WHERE id = p_factura_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'factura no encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['super_admin','admin','admin_org','contador','tesorero']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.facturas
  SET facturapi_id = NULL,
      facturapi_claim_at = NULL,
      facturapi_pendiente_id = NULL,
      facturapi_pendiente_at = NULL
  WHERE id = p_factura_id
    AND facturapi_id LIKE 'PENDING:%'
    AND facturapi_claim_at IS NOT NULL
    AND facturapi_claim_at < now() - make_interval(mins => GREATEST(COALESCE(p_min_edad_minutos, 5), 5));
  GET DIAGNOSTICS v_liberado = ROW_COUNT;
  RETURN v_liberado;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.liberar_claim_rep_huerfano(p_pago_id uuid, p_min_edad_minutos integer DEFAULT 5) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_filas int := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  SELECT organization_id INTO v_org
  FROM public.pagos_factura
  WHERE id = p_pago_id;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'pago no encontrado' USING ERRCODE = 'P0002';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['super_admin','admin','admin_org','contador','tesorero']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  UPDATE public.pagos_factura
  SET facturapi_rep_id = NULL,
      facturapi_rep_claim_at = NULL,
      facturapi_rep_pendiente_id = NULL,
      facturapi_rep_pendiente_at = NULL
  WHERE id = p_pago_id
    AND facturapi_rep_id LIKE 'PENDING:%'
    AND facturapi_rep_claim_at IS NOT NULL
    AND facturapi_rep_claim_at < now() - make_interval(mins => GREATEST(COALESCE(p_min_edad_minutos, 5), 5));
  GET DIAGNOSTICS v_filas = ROW_COUNT;
  RETURN v_filas > 0;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 9. SQL-H5: Helpers internos de lectura cerrados a service_role
-- ============================================================================
REVOKE ALL ON FUNCTION public.resolver_porcentaje_comision(uuid, uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolver_porcentaje_comision(uuid, uuid, uuid, uuid) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.resolver_clave_sat(uuid, text) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.resolver_clave_sat(uuid, text) TO service_role;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.cxp_umbral_sin_vinculo(uuid) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.cxp_umbral_sin_vinculo(uuid) TO service_role;
--> statement-breakpoint

-- ============================================================================
-- 10. SQL-H6: Sustitución de facturas y antigüedad CxC
-- ============================================================================
CREATE OR REPLACE FUNCTION public.eliminar_factura_borrador(p_factura_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_factura                public.facturas;
  v_caller_org             uuid;
  v_candidatas             uuid[] := ARRAY[]::uuid[];
  v_revertidas             uuid[] := ARRAY[]::uuid[];
  v_conservadas            uuid[] := ARRAY[]::uuid[];
  v_pid                    uuid;
  v_tiene_hermano_vivo     boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sesión requerida' USING ERRCODE = '42501';
  END IF;
  IF p_factura_id IS NULL THEN
    RAISE EXCEPTION 'factura_id es obligatorio';
  END IF;
  SELECT * INTO v_factura FROM public.facturas WHERE id = p_factura_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Factura no encontrada';
  END IF;
  IF v_factura.estado <> 'Borrador'::estado_factura THEN
    RAISE EXCEPTION 'Sólo se pueden eliminar facturas en estado Borrador (estado actual: %)', v_factura.estado;
  END IF;
  IF v_factura.facturapi_id IS NOT NULL OR v_factura.uuid_fiscal IS NOT NULL THEN
    RAISE EXCEPTION 'La factura ya fue timbrada y no puede eliminarse';
  END IF;
  v_caller_org := public.current_user_org_id();
  IF NOT (public.has_role(auth.uid(), 'admin_org'::app_role)
          OR public.has_role(auth.uid(), 'contador'::app_role)
          OR public.has_role(auth.uid(), 'super_admin'::app_role)) THEN
    RAISE EXCEPTION 'No tienes permiso para eliminar borradores de factura';
  END IF;
  IF NOT public.has_role(auth.uid(), 'super_admin'::app_role)
     AND v_factura.organization_id IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'No puedes eliminar borradores de otra organización';
  END IF;
  PERFORM public._assert_writer(v_factura.organization_id);
  IF v_factura.deleted_at IS NOT NULL THEN
    RETURN;
  END IF;
  IF v_factura.facturapi_pendiente_id IS NOT NULL
     OR v_factura.snapshot_emision IS NOT NULL THEN
    RAISE EXCEPTION 'La factura tiene una emisión pendiente o registrada y no puede eliminarse';
  END IF;
  SELECT COALESCE(array_agg(id), ARRAY[]::uuid[])
    INTO v_candidatas
  FROM public.proformas
  WHERE factura_id = p_factura_id OR factura_secundaria_id = p_factura_id;
  IF v_factura.proforma_id IS NOT NULL THEN
    v_candidatas := array(SELECT DISTINCT unnest(v_candidatas || ARRAY[v_factura.proforma_id]));
  END IF;
  v_candidatas := array(
    SELECT DISTINCT x
    FROM unnest(
      v_candidatas || COALESCE(
        (
          SELECT array_agg(DISTINCT cf.proforma_id_origen)
          FROM public.conceptos_factura cf
          WHERE cf.factura_id = p_factura_id
            AND cf.proforma_id_origen IS NOT NULL
            AND cf.deleted_at IS NULL
        ),
        ARRAY[]::uuid[]
      )
    ) AS t(x)
    WHERE x IS NOT NULL
  );
  PERFORM id FROM public.proformas
   WHERE id = ANY(v_candidatas)
   ORDER BY id FOR UPDATE;
  IF array_length(v_candidatas, 1) IS NOT NULL THEN
    FOREACH v_pid IN ARRAY v_candidatas LOOP
      SELECT EXISTS (
        SELECT 1
        FROM public.facturas f
        WHERE f.id <> p_factura_id
          AND f.deleted_at IS NULL
          AND f.estado NOT IN ('Cancelada'::estado_factura, 'Sustituida'::estado_factura)
          AND (
            f.proforma_id = v_pid
            OR EXISTS (
              SELECT 1 FROM public.proformas p
              WHERE p.id = v_pid AND f.id IN (p.factura_id, p.factura_secundaria_id)
            )
            OR EXISTS (
              SELECT 1
              FROM public.conceptos_factura cf
              WHERE cf.factura_id = f.id
                AND cf.proforma_id_origen = v_pid
                AND cf.deleted_at IS NULL
            )
          )
      ) INTO v_tiene_hermano_vivo;
      IF v_tiene_hermano_vivo THEN
        v_conservadas := v_conservadas || v_pid;
      ELSE
        v_revertidas := v_revertidas || v_pid;
      END IF;
    END LOOP;
  END IF;
  IF array_length(v_revertidas, 1) IS NOT NULL THEN
    UPDATE public.proformas
       SET factura_id            = NULL,
           factura_secundaria_id = NULL,
           estado_proforma       = 'pendiente',
           fecha_facturacion     = NULL,
           updated_at            = now()
     WHERE id = ANY(v_revertidas);
  END IF;
  UPDATE public.proformas
     SET factura_id = CASE WHEN factura_id = p_factura_id THEN NULL ELSE factura_id END,
         factura_secundaria_id = CASE WHEN factura_secundaria_id = p_factura_id THEN NULL ELSE factura_secundaria_id END,
         updated_at = now()
   WHERE id = ANY(v_conservadas)
     AND (factura_id = p_factura_id OR factura_secundaria_id = p_factura_id);
  UPDATE public.conceptos_factura
     SET deleted_at = now(), deleted_by = auth.uid()
   WHERE factura_id = p_factura_id AND deleted_at IS NULL;
  UPDATE public.facturas
     SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
   WHERE id = p_factura_id;
  IF v_factura.sustituye_a IS NOT NULL THEN
    UPDATE public.facturas
       SET sustituida_por = NULL
     WHERE id = v_factura.sustituye_a
       AND sustituida_por = p_factura_id;
  END IF;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  )
  VALUES (
    v_factura.organization_id, auth.uid(),
    (SELECT email FROM auth.users WHERE id = auth.uid()),
    'factura.borrador_eliminado', 'facturacion', p_factura_id, v_factura.numero,
    jsonb_build_object(
      'proformas_revertidas', v_revertidas,
      'proformas_conservadas_por_sibling', v_conservadas,
      'origen', v_factura.origen,
      'baja_logica', true,
      'total_antes_de_baja', v_factura.total
    )
  );
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.duplicar_factura_para_sustitucion(p_factura_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller uuid := auth.uid();
  v_old public.facturas%ROWTYPE;
  v_sust_estado text;
  v_new_id uuid := gen_random_uuid();
  v_new_numero text;
BEGIN
  IF v_caller IS NULL THEN
    RAISE EXCEPTION 'unauthenticated' USING ERRCODE = '28000';
  END IF;
  SELECT * INTO v_old FROM public.facturas
  WHERE id = p_factura_id AND deleted_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'factura_not_found' USING ERRCODE = 'P0002';
  END IF;
  IF v_old.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_old.organization_id)
     OR NOT public.has_any_role_in_org_exact(
       v_caller,
       ARRAY['admin_org','admin','super_admin','contador','auxiliar_contable','tesorero']::public.app_role[],
       v_old.organization_id
     ) THEN
    RAISE EXCEPTION 'forbidden: requiere rol admin, contador o tesorero' USING ERRCODE = '42501';
  END IF;
  IF v_old.uuid_fiscal IS NULL THEN
    RAISE EXCEPTION 'factura_sin_uuid: sólo se puede sustituir un CFDI timbrado' USING ERRCODE = 'P0001';
  END IF;
  IF v_old.sustituida_por IS NOT NULL THEN
    SELECT estado::text INTO v_sust_estado
      FROM public.facturas
     WHERE id = v_old.sustituida_por
       AND deleted_at IS NULL;
    IF v_sust_estado IS NOT NULL AND v_sust_estado NOT IN ('Cancelada','Sustituida') THEN
      RAISE EXCEPTION 'factura_ya_sustituida' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_old.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'factura_ya_cancelada' USING ERRCODE = 'P0001';
  END IF;
  v_new_numero := v_old.numero || '-R';
  WHILE EXISTS (SELECT 1 FROM public.facturas WHERE organization_id = v_old.organization_id AND numero = v_new_numero) LOOP
    v_new_numero := v_new_numero || '1';
  END LOOP;
  INSERT INTO public.facturas (
    id, organization_id, cliente_id, cliente_nombre, expediente,
    cotizacion_id, embarque_id, proforma_id,
    numero, serie, serie_id,
    fecha_emision, fecha_vencimiento, dias_credito,
    moneda, tipo_cambio, subtotal, iva, ret_isr, ret_iva, total,
    metodo_pago, forma_pago, uso_cfdi, rfc_cliente,
    notas, referencia_bl,
    snapshot_emision,
    estado, origen,
    sustituye_a
  ) VALUES (
    v_new_id, v_old.organization_id, v_old.cliente_id, v_old.cliente_nombre, v_old.expediente,
    v_old.cotizacion_id, v_old.embarque_id, v_old.proforma_id,
    v_new_numero, v_old.serie, v_old.serie_id,
    CURRENT_DATE, CURRENT_DATE + COALESCE(v_old.dias_credito, 0), v_old.dias_credito,
    v_old.moneda, v_old.tipo_cambio, v_old.subtotal, v_old.iva, v_old.ret_isr, v_old.ret_iva, v_old.total,
    v_old.metodo_pago, v_old.forma_pago, v_old.uso_cfdi, v_old.rfc_cliente,
    COALESCE(v_old.notas, '') || E'\n[Sustituye a ' || v_old.numero || ']',
    v_old.referencia_bl,
    NULL,
    'Borrador', v_old.origen,
    v_old.id
  );
  UPDATE public.facturas SET sustituida_por = v_new_id WHERE id = v_old.id;
  PERFORM public._copiar_conceptos_factura_reemplazo(v_new_id,v_old.id,NULL);
  INSERT INTO public.factura_embarques (factura_id, embarque_id, organization_id, activa)
  SELECT v_new_id, embarque_id, organization_id, true
  FROM public.factura_embarques
  WHERE factura_id = v_old.id
  ON CONFLICT DO NOTHING;
  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_old.organization_id,
    v_caller,
    COALESCE((SELECT email FROM auth.users WHERE id = v_caller), ''),
    'factura_duplicada_para_sustitucion',
    'facturacion',
    v_new_id,
    COALESCE(v_new_numero, ''),
    jsonb_build_object('factura_original_id', v_old.id, 'factura_original_uuid', v_old.uuid_fiscal, 'numero_nuevo', v_new_numero)
  );
  RETURN v_new_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cxc_aging_clientes(p_org uuid DEFAULT NULL::uuid, p_fecha date DEFAULT CURRENT_DATE) RETURNS TABLE(cliente_id uuid, cliente_nombre text, moneda text, saldo_total numeric, vigente numeric, d_1_30 numeric, d_31_60 numeric, d_61_90 numeric, mas_90 numeric, num_facturas integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.current_user_org_id();
  v_org uuid;
  v_is_super boolean := public.has_role(auth.uid(), 'super_admin'::app_role);
BEGIN
  IF v_caller_org IS NULL AND NOT v_is_super THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: usuario sin organización activa' USING ERRCODE='42501';
  END IF;
  IF v_is_super THEN
    IF p_org IS NULL THEN
      RAISE EXCEPTION 'LC_ORG_REQUERIDA: selecciona una organización para ver este reporte' USING ERRCODE='42501';
    END IF;
    v_org := p_org;
  ELSIF p_org IS NOT NULL AND p_org IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: no puedes consultar el aging de otra organización' USING ERRCODE='42501';
  ELSE
    v_org := v_caller_org;
  END IF;
  RETURN QUERY
  WITH pagado AS (
    SELECT pf.factura_id, COALESCE(SUM(pf.monto_aplicado_factura), 0) AS pagado
    FROM public.pagos_factura pf
    JOIN public.facturas f ON f.id = pf.factura_id AND f.deleted_at IS NULL
    WHERE pf.deleted_at IS NULL
      AND NOT public.pago_rep_anulado(pf.estado_rep)
      AND (v_org IS NULL OR f.organization_id = v_org)
    GROUP BY pf.factura_id
  ),
  nc AS (
    SELECT ncf.factura_id,
           COALESCE(SUM(public.nc_convertida_a_moneda_factura(
             ncf.monto, ncf.moneda::text, ncf.tipo_cambio, f.moneda::text, f.tipo_cambio)), 0) AS aplicado
    FROM public.factura_notas_credito ncf
    JOIN public.facturas f ON f.id = ncf.factura_id AND f.deleted_at IS NULL
    WHERE ncf.estado IN ('Timbrada','Aplicada') AND ncf.deleted_at IS NULL
      AND (v_org IS NULL OR f.organization_id = v_org)
    GROUP BY ncf.factura_id
  ),
  saldos AS (
    SELECT
      f.cliente_id,
      f.cliente_nombre,
      UPPER(COALESCE(f.moneda::text, 'MXN')) AS moneda,
      f.id AS factura_id,
      GREATEST(f.total - COALESCE(pg.pagado, 0) - COALESCE(nc.aplicado, 0), 0) AS saldo,
      (p_fecha - COALESCE(f.fecha_vencimiento, f.fecha_emision))::int AS dias_vencido
    FROM public.facturas f
    LEFT JOIN pagado pg ON pg.factura_id = f.id
    LEFT JOIN nc ON nc.factura_id = f.id
    WHERE f.deleted_at IS NULL
      AND (f.estado IN ('Emitida', 'Parcialmente pagada', 'Vencida')
        OR (f.estado = 'Pagada' AND COALESCE(pg.pagado, 0) > 0))
      AND COALESCE(f.cancellation_status, 'none') NOT IN ('pending','verifying','accepted')
      AND f.estado <> 'Sustituida'
      AND NOT EXISTS (
        SELECT 1 FROM public.refacturaciones r
        WHERE r.factura_original_id = f.id AND r.estado = 'completado'
      )
      AND (v_org IS NULL OR f.organization_id = v_org)
  )
  SELECT
    s.cliente_id,
    MAX(s.cliente_nombre),
    s.moneda,
    SUM(ROUND(s.saldo, 2)),
    SUM(CASE WHEN s.dias_vencido <= 0 THEN ROUND(s.saldo, 2) ELSE 0 END),
    SUM(CASE WHEN s.dias_vencido BETWEEN 1 AND 30 THEN ROUND(s.saldo, 2) ELSE 0 END),
    SUM(CASE WHEN s.dias_vencido BETWEEN 31 AND 60 THEN ROUND(s.saldo, 2) ELSE 0 END),
    SUM(CASE WHEN s.dias_vencido BETWEEN 61 AND 90 THEN ROUND(s.saldo, 2) ELSE 0 END),
    SUM(CASE WHEN s.dias_vencido > 90 THEN ROUND(s.saldo, 2) ELSE 0 END),
    COUNT(*)::int
  FROM saldos s
  WHERE ROUND(s.saldo, 2) > 0
  GROUP BY s.cliente_id, s.moneda
  ORDER BY SUM(ROUND(s.saldo, 2)) DESC;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 11. SQL-H7: assert_movimiento_pago_consistente — cruce FX en pago_factura_id
-- ============================================================================
CREATE OR REPLACE FUNCTION public.assert_movimiento_pago_consistente() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_pago_org uuid;
  v_cuenta_cobro uuid;
  v_forma_cobro text;
  v_pago_moneda text;
  v_pago_monto numeric;
  v_pago_tc numeric;
  v_pago_es_ajuste boolean;
  v_lote_proveedor uuid;
  v_metodo_proveedor text;
  v_cuenta_moneda text;
  v_vinculos int;
  v_mov numeric;
  v_ant_estado text;
  v_ant_devuelto numeric;
  v_es_devolucion boolean := false;
  v_tol numeric := 0;
BEGIN
  IF NEW.pago_proveedor_id IS NOT NULL OR NEW.pago_proveedor_lote_id IS NOT NULL THEN
    IF COALESCE(NULLIF(NULLIF(current_setting('role', true), 'none'), ''), session_user::text)
         NOT IN ('postgres', 'service_role', 'supabase_admin')
       AND (public.org_scope() IS NULL OR NEW.organization_id IS DISTINCT FROM public.org_scope()) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el movimiento está fuera de la organización activa'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  v_vinculos :=
      (CASE WHEN NEW.pago_factura_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NEW.pago_proveedor_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NEW.anticipo_proveedor_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NEW.pago_proveedor_lote_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NEW.pago_factura_lote_id IS NOT NULL THEN 1 ELSE 0 END)
    + (CASE WHEN NEW.traspaso_id IS NOT NULL THEN 1 ELSE 0 END);
  IF v_vinculos > 1 THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_DOBLE_VINCULO: un movimiento no puede vincularse a más de un origen (pago de factura, pago de proveedor, lote de pago, anticipo o traspaso)'
      USING ERRCODE = 'P0001';
  END IF;
  IF NEW.cuenta_bancaria_id IS NOT NULL THEN
    SELECT moneda::text INTO v_cuenta_moneda
    FROM public.cuentas_bancarias
    WHERE id = NEW.cuenta_bancaria_id AND deleted_at IS NULL;
  END IF;
  IF NEW.pago_factura_id IS NOT NULL THEN
    SELECT organization_id, moneda::text, COALESCE(monto,0), tipo_cambio, cuenta_bancaria_id, forma_pago
      INTO v_pago_org, v_pago_moneda, v_pago_monto, v_pago_tc, v_cuenta_cobro, v_forma_cobro
    FROM public.pagos_factura
    WHERE id = NEW.pago_factura_id AND deleted_at IS NULL;
    IF v_pago_org IS NULL THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_PAGO_INEXISTENTE: el pago de factura % no existe o está eliminado', NEW.pago_factura_id
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_org IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el pago de factura pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_cuenta_moneda IS NOT NULL AND v_pago_moneda IS DISTINCT FROM v_cuenta_moneda THEN
      IF NOT (
        (v_pago_moneda IN ('USD','EUR') AND v_cuenta_moneda = 'MXN')
        OR (v_pago_moneda = 'MXN' AND v_cuenta_moneda IN ('USD','EUR'))
      ) THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: no hay conversión compatible entre pago (%) y cuenta (%)',
          v_pago_moneda, v_cuenta_moneda
          USING ERRCODE = 'P0001';
      END IF;
      IF COALESCE(v_pago_tc, 0) <= 0 OR v_pago_tc::text IN ('NaN','Infinity','-Infinity') THEN
        RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: falta tipo de cambio para comparar el pago en % con la cuenta en %',
          v_pago_moneda, v_cuenta_moneda
          USING ERRCODE = 'P0001';
      END IF;
      v_pago_monto := ROUND(CASE
        WHEN v_pago_moneda IN ('USD','EUR') AND v_cuenta_moneda = 'MXN' THEN v_pago_monto * v_pago_tc
        ELSE v_pago_monto / v_pago_tc
      END, 2);
    END IF;
    IF v_cuenta_cobro IS NOT NULL AND v_cuenta_cobro IS DISTINCT FROM NEW.cuenta_bancaria_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_CUENTA_COBRO: el cobro corresponde a otra cuenta bancaria'
        USING ERRCODE = 'P0001';
    END IF;
    IF NEW.cuenta_bancaria_id IS NOT NULL AND lower(btrim(v_forma_cobro)) IN ('01', 'efectivo') THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_COBRO_EFECTIVO: un cobro en efectivo no es un depósito bancario'
        USING ERRCODE = 'P0001';
    END IF;
    IF COALESCE(NEW.abono, 0) <= 0 OR COALESCE(NEW.cargo, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_COBRO: un cobro de cliente sólo puede vincularse a un depósito (abono) en la cuenta, no a un cargo'
        USING ERRCODE = 'P0001';
    END IF;
    v_tol := public.tolerancia_conciliacion_moneda(COALESCE(v_cuenta_moneda, v_pago_moneda));
    v_mov := GREATEST(COALESCE(NEW.abono,0), COALESCE(NEW.cargo,0));
    IF v_mov > 0 AND v_pago_monto > 0 AND abs(v_mov - v_pago_monto) > v_tol THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_MONTO_MISMATCH: el movimiento por % no coincide con el pago por % (tolerancia % %)',
        v_mov, v_pago_monto, v_tol, COALESCE(v_cuenta_moneda, v_pago_moneda, 'moneda desconocida')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.pago_proveedor_id IS NOT NULL THEN
    SELECT organization_id, moneda::text, COALESCE(monto,0), tipo_cambio_usd, es_ajuste, lote_id, metodo_pago
      INTO v_pago_org, v_pago_moneda, v_pago_monto, v_pago_tc, v_pago_es_ajuste, v_lote_proveedor, v_metodo_proveedor
    FROM public.pagos_proveedor
    WHERE id = NEW.pago_proveedor_id AND deleted_at IS NULL;
    IF v_pago_org IS NULL THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_PAGO_INEXISTENTE: el pago de proveedor % no existe o está eliminado', NEW.pago_proveedor_id
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_org IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el pago de proveedor pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_es_ajuste THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un ajuste no monetario no puede vincularse a un movimiento bancario'
        USING ERRCODE = 'P0001';
    END IF;
    IF (v_lote_proveedor IS NOT NULL OR lower(btrim(v_metodo_proveedor)) IN ('efectivo','01'))
       AND (TG_OP = 'INSERT' OR NEW.pago_proveedor_id IS DISTINCT FROM OLD.pago_proveedor_id
            OR (OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL)
            OR (OLD.estado_conciliacion IS DISTINCT FROM 'Conciliado' AND NEW.estado_conciliacion = 'Conciliado')) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_PAGO_NO_CONCILIABLE: usa el cargo compartido para el lote y deja el efectivo fuera del banco'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_cuenta_moneda IS NOT NULL AND v_pago_moneda IS DISTINCT FROM v_cuenta_moneda THEN
      IF NOT ((v_pago_moneda = 'USD' AND v_cuenta_moneda = 'MXN')
              OR (v_pago_moneda = 'MXN' AND v_cuenta_moneda = 'USD')) THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: no hay conversión compatible entre pago (%) y cuenta (%)',
          v_pago_moneda, v_cuenta_moneda USING ERRCODE = 'P0001';
      END IF;
      IF COALESCE(v_pago_tc, 0) <= 0 OR v_pago_tc::text IN ('NaN','Infinity','-Infinity') THEN
        RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: falta tipo de cambio para comparar el pago en % con la cuenta en %',
          v_pago_moneda, v_cuenta_moneda USING ERRCODE = 'P0001';
      END IF;
      v_pago_monto := ROUND(CASE WHEN v_pago_moneda = 'USD' THEN v_pago_monto * v_pago_tc
                               ELSE v_pago_monto / v_pago_tc END, 2);
    END IF;
    IF COALESCE(NEW.cargo, 0) <= 0 OR COALESCE(NEW.abono, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_PAGO: un pago a proveedor sólo puede vincularse a un retiro (cargo) de la cuenta, no a un abono'
        USING ERRCODE = 'P0001';
    END IF;
    v_tol := public.tolerancia_conciliacion_moneda(COALESCE(v_cuenta_moneda, v_pago_moneda));
    v_mov := GREATEST(COALESCE(NEW.cargo,0), COALESCE(NEW.abono,0));
    IF v_mov > 0 AND v_pago_monto > 0 AND abs(v_mov - v_pago_monto) > v_tol THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_MONTO_MISMATCH: el movimiento por % no coincide con el pago por % (tolerancia % %)',
        v_mov, v_pago_monto, v_tol, COALESCE(v_cuenta_moneda, v_pago_moneda, 'moneda desconocida')
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.pago_proveedor_lote_id IS NOT NULL THEN
    SELECT organization_id, moneda::text INTO v_pago_org, v_pago_moneda
    FROM public.pagos_proveedor_lote
    WHERE id = NEW.pago_proveedor_lote_id AND deleted_at IS NULL;
    IF v_pago_org IS NULL THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_LOTE_INEXISTENTE: el lote de pago % no existe o está eliminado', NEW.pago_proveedor_lote_id
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_org IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el lote de pago pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_cuenta_moneda IS NOT NULL AND v_pago_moneda IS DISTINCT FROM v_cuenta_moneda THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: la moneda del lote (%) no coincide con la cuenta bancaria (%)',
        v_pago_moneda, v_cuenta_moneda
        USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.pagos_proveedor p
               WHERE p.lote_id = NEW.pago_proveedor_lote_id
                 AND p.organization_id IS DISTINCT FROM NEW.organization_id) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el lote contiene registros de otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.pagos_proveedor p
               WHERE p.lote_id = NEW.pago_proveedor_lote_id
                 AND p.organization_id = NEW.organization_id AND p.es_ajuste) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un lote con ajustes no monetarios no puede vincularse a un movimiento bancario'
        USING ERRCODE = 'P0001';
    END IF;
    IF COALESCE(NEW.cargo, 0) <= 0 OR COALESCE(NEW.abono, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_PAGO: un pago en lote a proveedores sólo puede vincularse a un retiro (cargo) de la cuenta, no a un abono'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.pago_factura_lote_id IS NOT NULL THEN
    SELECT organization_id, moneda::text INTO v_pago_org, v_pago_moneda
    FROM public.pagos_factura_lote
    WHERE id = NEW.pago_factura_lote_id AND deleted_at IS NULL;
    IF v_pago_org IS NULL THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_LOTE_COBRO_INEXISTENTE: el lote de cobro % no existe o está eliminado', NEW.pago_factura_lote_id
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_org IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el lote de cobro pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_cuenta_moneda IS NOT NULL AND v_pago_moneda IS DISTINCT FROM v_cuenta_moneda THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: la moneda del lote de cobro (%) no coincide con la cuenta bancaria (%)',
        v_pago_moneda, v_cuenta_moneda
        USING ERRCODE = 'P0001';
    END IF;
    IF COALESCE(NEW.abono, 0) <= 0 OR COALESCE(NEW.cargo, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_COBRO: un cobro en lote a clientes sólo puede vincularse a un depósito (abono) en la cuenta, no a un cargo'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF NEW.anticipo_proveedor_id IS NOT NULL THEN
    SELECT organization_id, moneda::text, estado::text, COALESCE(monto_devuelto, 0)
      INTO v_pago_org, v_pago_moneda, v_ant_estado, v_ant_devuelto
    FROM public.anticipos_proveedor
    WHERE id = NEW.anticipo_proveedor_id;
    IF v_pago_org IS NULL THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ANTICIPO_INEXISTENTE: el anticipo % no existe', NEW.anticipo_proveedor_id
        USING ERRCODE = 'P0001';
    END IF;
    IF v_pago_org IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el anticipo pertenece a otra organización'
        USING ERRCODE = 'P0001';
    END IF;
    IF v_cuenta_moneda IS NOT NULL AND v_pago_moneda IS DISTINCT FROM v_cuenta_moneda THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: la moneda del anticipo (%) no coincide con la cuenta bancaria (%)',
        v_pago_moneda, v_cuenta_moneda
        USING ERRCODE = 'P0001';
    END IF;
    v_es_devolucion := NEW.hash_dedupe = 'devolucion-' || NEW.anticipo_proveedor_id::text;
    IF v_es_devolucion THEN
      IF v_ant_estado IS DISTINCT FROM 'devuelto' THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_ANTICIPO_DEVOLUCION_INVALIDA: el anticipo % no está devuelto; un abono sólo procede como devolución registrada', NEW.anticipo_proveedor_id
          USING ERRCODE = 'P0001';
      END IF;
      IF COALESCE(NEW.abono, 0) <= 0 OR COALESCE(NEW.cargo, 0) <> 0 THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_DEVOLUCION: la devolución de un anticipo sólo puede vincularse a un depósito (abono) en la cuenta, no a un cargo'
          USING ERRCODE = 'P0001';
      END IF;
      v_tol := public.tolerancia_conciliacion_moneda(COALESCE(v_cuenta_moneda, v_pago_moneda));
      IF abs(COALESCE(NEW.abono, 0) - v_ant_devuelto) > v_tol THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_MONTO_MISMATCH: el depósito por % no coincide con el monto devuelto del anticipo % (tolerancia % %)',
          COALESCE(NEW.abono, 0), v_ant_devuelto, v_tol, COALESCE(v_cuenta_moneda, v_pago_moneda, 'moneda desconocida')
          USING ERRCODE = 'P0001';
      END IF;
    ELSE
      IF COALESCE(NEW.cargo, 0) <= 0 OR COALESCE(NEW.abono, 0) <> 0 THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_PAGO: un anticipo a proveedor sólo puede vincularse a un retiro (cargo) de la cuenta, no a un abono'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 12. SQL-H8: guard_edicion_factura_proveedor — proveedor_id / embarque_id
-- ============================================================================
CREATE OR REPLACE FUNCTION public.guard_edicion_factura_proveedor() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NEW.moneda IS DISTINCT FROM OLD.moneda AND (
    EXISTS (SELECT 1 FROM public.pagos_proveedor pp
             WHERE pp.proveedor_factura_id = OLD.id AND pp.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.proveedor_notas_credito nc
                WHERE nc.proveedor_factura_id = OLD.id AND nc.estado = 'Aplicada' AND nc.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.anticipos_aplicaciones aa
                WHERE aa.proveedor_factura_id = OLD.id AND aa.deleted_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'LC_CXP_MONEDA_CON_APLICACIONES: la moneda no puede cambiar mientras existan pagos, notas de crédito o anticipos aplicados. Usa el flujo autorizado de reverso antes de corregir la moneda.'
      USING ERRCODE = '23514';
  END IF;
  IF NEW.proveedor_id IS DISTINCT FROM OLD.proveedor_id AND (
    EXISTS (SELECT 1 FROM public.pagos_proveedor pp
             WHERE pp.proveedor_factura_id = OLD.id AND pp.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.proveedor_notas_credito nc
                WHERE nc.proveedor_factura_id = OLD.id AND nc.estado = 'Aplicada' AND nc.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.anticipos_aplicaciones aa
                WHERE aa.proveedor_factura_id = OLD.id AND aa.deleted_at IS NULL)
  ) THEN
    RAISE EXCEPTION 'LC_CXP_PROVEEDOR_CON_APLICACIONES: el proveedor no puede cambiar mientras existan pagos, notas de crédito o anticipos aplicados. Usa el flujo autorizado de reverso antes de cambiar el proveedor.'
      USING ERRCODE = '23514';
  END IF;
  IF OLD.estado_aprobacion = 'aprobada' AND (
    NEW.folio_proveedor IS DISTINCT FROM OLD.folio_proveedor
    OR NEW.fecha_emision IS DISTINCT FROM OLD.fecha_emision
    OR NEW.moneda IS DISTINCT FROM OLD.moneda
    OR NEW.proveedor_id IS DISTINCT FROM OLD.proveedor_id
    OR NEW.embarque_id IS DISTINCT FROM OLD.embarque_id
    OR ROUND(NEW.tipo_cambio_usd, 4) IS DISTINCT FROM ROUND(OLD.tipo_cambio_usd, 4)
    OR ROUND(NEW.subtotal, 2) IS DISTINCT FROM ROUND(OLD.subtotal, 2)
    OR ROUND(NEW.iva, 2) IS DISTINCT FROM ROUND(OLD.iva, 2)
    OR ROUND(NEW.ieps, 2) IS DISTINCT FROM ROUND(OLD.ieps, 2)
    OR ROUND(NEW.retenciones, 2) IS DISTINCT FROM ROUND(OLD.retenciones, 2)
  ) THEN
    NEW.estado_aprobacion := 'pendiente';
    NEW.aprobada_por := NULL;
    NEW.aprobada_at := NULL;
    NEW.aprobacion_heredada := false;
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 13. SQL-H9: restaurar_embarque_cascade & purgar_embarque_cascade
-- ============================================================================
CREATE OR REPLACE FUNCTION public.restaurar_embarque_cascade(p_embarque_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_locked_org uuid;
  v_deleted_at timestamptz;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  SELECT organization_id INTO v_org
    FROM public.embarques
   WHERE id = p_embarque_id AND deleted_at IS NOT NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'Permisos insuficientes' USING ERRCODE = '42501';
  END IF;
  PERFORM public._h14_mutex_baja_embarque(v_org, true);
  SELECT organization_id, deleted_at INTO v_locked_org, v_deleted_at
    FROM public.embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND OR v_deleted_at IS NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado en papelera';
  END IF;
  IF v_locked_org IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  IF auth.uid() IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF v_locked_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_locked_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
       v_locked_org
     ) THEN
    RAISE EXCEPTION 'Permisos insuficientes' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('app.papelera_restore', 'on', true);
  UPDATE public.embarques SET deleted_at = NULL, deleted_by = NULL WHERE id = p_embarque_id;
  UPDATE public.conceptos_venta       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.conceptos_costo       SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.documentos_embarque   SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.notas_embarque        SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.eventos_embarque      SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.embarque_contenedores SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.facturas              SET deleted_at = NULL, deleted_by = NULL WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.seguros_embarque      SET deleted_at = NULL                    WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  UPDATE public.almacenaje_servicios  SET deleted_at = NULL, deleted_by = NULL, updated_at = now() WHERE embarque_id = p_embarque_id AND organization_id = v_locked_org AND deleted_at = v_deleted_at;
  PERFORM set_config('app.papelera_restore', 'off', true);
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.purgar_embarque_cascade(p_embarque_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_org_mutex uuid;
  v_deleted_at timestamptz;
  v_motivos jsonb;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'No autenticado'; END IF;
  SELECT organization_id, deleted_at INTO v_org, v_deleted_at FROM public.embarques
    WHERE id = p_embarque_id AND deleted_at IS NOT NULL;
  IF v_org IS NULL THEN RAISE EXCEPTION 'Sólo embarques en papelera pueden purgarse'; END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'Sólo admin / super_admin pueden purgar' USING ERRCODE = '42501';
  END IF;
  v_org_mutex := v_org;
  PERFORM public._h14_mutex_baja_embarque(v_org_mutex, true);
  SELECT organization_id, deleted_at INTO v_org, v_deleted_at FROM public.embarques
    WHERE id = p_embarque_id AND deleted_at IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Sólo embarques en papelera pueden purgarse'; END IF;
  IF v_org IS DISTINCT FROM v_org_mutex THEN
    RAISE EXCEPTION 'LC_EMBARQUE_EN_USO: el embarque cambió de organización; consulta el estado y vuelve a intentarlo'
      USING ERRCODE = '55P03';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['super_admin','admin','admin_org']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'Sólo admin / super_admin pueden purgar' USING ERRCODE = '42501';
  END IF;
  v_motivos := public._h14_dependencias_baja_embarque(p_embarque_id, v_org,
    v_org = public.current_user_org_id());
  IF v_motivos IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin acceso al embarque' USING ERRCODE = '42501';
  END IF;
  IF (v_motivos->>'bloqueado')::boolean IS TRUE THEN
    RAISE EXCEPTION 'LC_EMBARQUE_BLOQUEADO: el embarque % tiene dependencias fiscales o está cerrado', v_motivos->>'expediente'
      USING HINT = v_motivos::text, ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.almacenaje_servicios s
     WHERE s.embarque_id = p_embarque_id
       AND s.organization_id = v_org
       AND s.deleted_at IS NULL
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_BLOQUEADO: el embarque tiene servicios de almacenaje activos'
      USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.conceptos_venta       WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.conceptos_costo       WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.documentos_embarque   WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.notas_embarque        WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.eventos_embarque      WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.embarque_contenedores WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.facturas              WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.seguros_embarque      WHERE embarque_id = p_embarque_id AND deleted_at = v_deleted_at;
  DELETE FROM public.almacenaje_salidas
   WHERE servicio_id IN (
     SELECT s.id
       FROM public.almacenaje_servicios s
      WHERE s.embarque_id = p_embarque_id
        AND s.organization_id = v_org
        AND s.deleted_at IS NOT NULL
   );
  DELETE FROM public.almacenaje_servicios
   WHERE embarque_id = p_embarque_id
     AND organization_id = v_org
     AND deleted_at IS NOT NULL;
  DELETE FROM public.embarques WHERE id = p_embarque_id;
END;
$$;
--> statement-breakpoint

-- ============================================================================
-- 14. OPS-H2 & OPS-M8: Almacenaje triggers, margen en mínimo, ajuste y TZ
-- ============================================================================
DROP TRIGGER IF EXISTS trg_almacenaje_sync_cotizacion ON public.cotizaciones;
--> statement-breakpoint
CREATE TRIGGER trg_almacenaje_sync_cotizacion
  AFTER INSERT OR UPDATE OF pricing_solicitud_id, almacenaje_tarifa_id, almacenaje_fecha_ingreso, almacenaje_fecha_salida, almacenaje_notas, almacenaje_cantidad, modo
  ON public.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION public._almacenaje_sync_cotizacion();
--> statement-breakpoint
DROP TRIGGER IF EXISTS trg_almacenaje_sync_solicitud ON public.crm_solicitudes_pricing;
--> statement-breakpoint
CREATE TRIGGER trg_almacenaje_sync_solicitud
  AFTER INSERT OR UPDATE OF servicio, incluye_almacenaje, almacenaje_fecha_ingreso, almacenaje_fecha_salida, almacenaje_notas, almacenaje_cantidad
  ON public.crm_solicitudes_pricing
  FOR EACH ROW EXECUTE FUNCTION public._almacenaje_sync_solicitud();
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.almacenaje_calcular_cargos(p_servicio_id uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  s public.almacenaje_servicios;
  t public.costeo_tarifas;
  v_entrada date;
  v_salida date;
  v_dias integer;
  v_periodos integer;
  v_venta numeric;
  v_costo numeric;
  v_minimo numeric;
  v_minimo_venta numeric;
  v_base numeric;
  v_precio_venta numeric;
BEGIN
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(s.organization_id);
  IF s.tarifa_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_TARIFA_REQUERIDA' USING ERRCODE = 'P0001'; END IF;
  SELECT * INTO t FROM public.costeo_tarifas
    WHERE id = s.tarifa_id AND organization_id = s.organization_id AND modo = 'Almacenaje';
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_ALMACEN_TARIFA_INVALIDA' USING ERRCODE = '22023'; END IF;
  v_entrada := COALESCE(s.fecha_ingreso_real, s.fecha_ingreso_estimada);
  v_salida := COALESCE(s.fecha_salida_real, s.fecha_salida_estimada);
  IF v_entrada IS NULL OR v_salida IS NULL OR v_salida < v_entrada THEN
    RAISE EXCEPTION 'LC_ALMACEN_FECHAS_INCOMPLETAS' USING ERRCODE = 'P0001';
  END IF;
  v_dias := v_salida - v_entrada + 1;
  v_periodos := CASE s.periodicidad
    WHEN 'Diaria' THEN v_dias
    WHEN 'Semanal' THEN CEIL(v_dias / 7.0)::integer
    ELSE CEIL(v_dias / 30.0)::integer
  END;
  SELECT cc.precio_venta INTO v_precio_venta
    FROM public.cotizacion_costos cc
   WHERE cc.cotizacion_id = s.cotizacion_id
     AND cc.deleted_at IS NULL
     AND cc.costeo_tarifa_id = s.tarifa_id
     AND lower(btrim(cc.concepto)) LIKE 'almacenaje%'
   ORDER BY cc.created_at DESC
   LIMIT 1;
  v_precio_venta := COALESCE(v_precio_venta, t.flete_base);
  v_base := v_periodos * s.cantidad_unidades;
  v_minimo := COALESCE(s.minimo, t.minimo, 0);
  v_minimo_venta := CASE
    WHEN t.flete_base > 0 THEN ROUND(v_minimo * (v_precio_venta / t.flete_base), 2)
    ELSE v_minimo
  END;
  v_costo := ROUND(GREATEST(v_minimo, v_base * t.flete_base), 2);
  v_venta := ROUND(GREATEST(v_minimo_venta, v_base * v_precio_venta), 2);
  RETURN jsonb_build_object(
    'servicio_id', s.id,
    'moneda', t.moneda,
    'fecha_ingreso', v_entrada,
    'fecha_salida', v_salida,
    'dias', v_dias,
    'periodos', v_periodos,
    'periodicidad', s.periodicidad,
    'unidad_cobro', s.unidad_cobro,
    'cantidad_unidades', s.cantidad_unidades,
    'cantidad_calculo', v_base,
    'tarifa_costo', t.flete_base,
    'tarifa_venta', v_precio_venta,
    'minimo', v_minimo,
    'minimo_venta', v_minimo_venta,
    'costo', v_costo,
    'venta', v_venta
  );
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_cargos(p_servicio_id uuid, p_request_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  s public.almacenaje_servicios;
  c jsonb;
  base_c public.conceptos_costo;
  base_v public.conceptos_venta;
  fila record;
  ajuste constant text := 'Ajuste a mínimo · Almacenaje';
  ajuste_c uuid;
  ajuste_v uuid;
  cantidad_real numeric;
  moneda_real public.moneda;
  costo_base numeric;
  venta_base numeric;
  delta_c numeric;
  delta_v numeric;
  v_proveedor text;
BEGIN
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_REQUEST_REQUERIDO' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.embarque_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(s.organization_id);
  IF s.cargos_request_id = p_request_id THEN
    RETURN public.almacenaje_calcular_cargos(s.id) || jsonb_build_object('replay', true);
  END IF;
  IF s.fecha_ingreso_real IS NULL OR s.fecha_salida_real IS NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_SALIDA_REQUERIDA' USING ERRCODE = 'P0001';
  END IF;
  IF s.cargos_confirmados_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_CARGOS_YA_CONFIRMADOS' USING ERRCODE = 'P0001';
  END IF;
  PERFORM public._assert_embarque_abierto_locked(s.embarque_id);
  c := public.almacenaje_calcular_cargos(s.id);
  BEGIN
    SELECT * INTO STRICT base_c FROM public.conceptos_costo
      WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
        AND lower(btrim(concepto)) LIKE 'almacenaje%' FOR UPDATE;
    SELECT * INTO STRICT base_v FROM public.conceptos_venta
      WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
        AND lower(btrim(descripcion)) LIKE 'almacenaje%' FOR UPDATE;
  EXCEPTION
    WHEN no_data_found THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_FALTANTES' USING ERRCODE = 'P0001';
    WHEN too_many_rows THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS' USING ERRCODE = 'P0001';
  END;
  FOR fila IN SELECT id FROM public.conceptos_costo
    WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
      AND lower(btrim(concepto)) = lower(ajuste) FOR UPDATE
  LOOP
    IF ajuste_c IS NOT NULL THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS'; END IF;
    ajuste_c := fila.id;
  END LOOP;
  FOR fila IN SELECT id FROM public.conceptos_venta
    WHERE embarque_id = s.embarque_id AND organization_id = s.organization_id AND deleted_at IS NULL
      AND lower(btrim(descripcion)) = lower(ajuste) FOR UPDATE
  LOOP
    IF ajuste_v IS NOT NULL THEN RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_AMBIGUOS'; END IF;
    ajuste_v := fila.id;
  END LOOP;
  IF EXISTS (
    SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN public.proveedor_facturas pf ON pf.id = pfc.proveedor_factura_id
    WHERE pfc.concepto_costo_id IN (base_c.id, ajuste_c) AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
  ) OR EXISTS (
    SELECT 1 FROM public.conceptos_venta
    WHERE id IN (base_v.id, ajuste_v) AND (proforma_id IS NOT NULL OR estado_facturacion <> 'pendiente')
  ) OR EXISTS (
    SELECT 1 FROM public.conceptos_costo
    WHERE id IN (base_c.id, ajuste_c) AND estado_liquidacion <> 'Pendiente'
  ) THEN
    RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_YA_DOCUMENTADOS' USING ERRCODE = 'P0001';
  END IF;
  cantidad_real := (c->>'cantidad_calculo')::numeric;
  moneda_real := (c->>'moneda')::public.moneda;
  costo_base := round(cantidad_real * (c->>'tarifa_costo')::numeric, 2);
  venta_base := round(cantidad_real * (c->>'tarifa_venta')::numeric, 2);
  delta_c := (c->>'costo')::numeric - costo_base;
  delta_v := (c->>'venta')::numeric - venta_base;
  SELECT nombre INTO v_proveedor FROM public.proveedores WHERE id = s.proveedor_id AND organization_id = s.organization_id;
  UPDATE public.conceptos_costo
     SET monto = costo_base,
         moneda = moneda_real, proveedor_id = s.proveedor_id, proveedor_nombre = COALESCE(v_proveedor, ''),
         updated_at = now()
   WHERE id = base_c.id;
  IF ajuste_c IS NOT NULL THEN
    IF delta_c > 0 THEN
      UPDATE public.conceptos_costo
         SET monto = delta_c,
             moneda = moneda_real, proveedor_id = s.proveedor_id, proveedor_nombre = COALESCE(v_proveedor, ''),
             updated_at = now()
       WHERE id = ajuste_c;
    ELSE
      UPDATE public.conceptos_costo
         SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
       WHERE id = ajuste_c;
    END IF;
  ELSIF delta_c > 0 THEN
    INSERT INTO public.conceptos_costo
      (organization_id, embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, tasa_iva_aplicada)
    VALUES (s.organization_id, s.embarque_id, ajuste, s.proveedor_id, COALESCE(v_proveedor, ''), moneda_real,
            delta_c, base_c.tasa_iva_aplicada);
  END IF;
  UPDATE public.conceptos_venta
     SET cantidad = CASE WHEN cantidad_real < 1 THEN 1 ELSE cantidad_real END,
         precio_unitario = CASE WHEN cantidad_real < 1 THEN venta_base ELSE (c->>'tarifa_venta')::numeric END,
         total = venta_base,
         moneda = moneda_real, updated_at = now()
   WHERE id = base_v.id;
  IF ajuste_v IS NOT NULL THEN
    IF delta_v > 0 THEN
      UPDATE public.conceptos_venta
         SET cantidad = 1,
             precio_unitario = delta_v,
             total = delta_v,
             moneda = moneda_real, updated_at = now()
       WHERE id = ajuste_v;
    ELSE
      UPDATE public.conceptos_venta
         SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now()
       WHERE id = ajuste_v;
    END IF;
  ELSIF delta_v > 0 THEN
    INSERT INTO public.conceptos_venta
      (organization_id, embarque_id, descripcion, moneda, cantidad, precio_unitario, total, aplica_iva, tasa_iva_aplicada, tipo_iva)
    VALUES (s.organization_id, s.embarque_id, ajuste, moneda_real, 1, delta_v, delta_v,
            base_v.aplica_iva, base_v.tasa_iva_aplicada, base_v.tipo_iva);
  END IF;
  UPDATE public.almacenaje_servicios
     SET cargos_confirmados_at = now(), cargos_confirmados_por = auth.uid(), cargos_request_id = p_request_id, updated_at = now()
   WHERE id = s.id;
  PERFORM public.registrar_bitacora('embarques', 'almacenaje_cargos_confirmados', s.embarque_id, '', c, s.organization_id, auth.uid());
  RETURN c || jsonb_build_object('replay', false);
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_ingreso(p_servicio_id uuid, p_fecha date, p_request_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  s public.almacenaje_servicios;
BEGIN
  IF p_fecha IS NULL OR p_request_id IS NULL OR p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_ALMACEN_FECHA_INVALIDA' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.almacenaje_servicios WHERE id = p_servicio_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR s.embarque_id IS NULL THEN RAISE EXCEPTION 'LC_ALMACEN_NO_ENCONTRADO' USING ERRCODE = 'P0002'; END IF;
  PERFORM public._almacenaje_assert_operacion(s.organization_id);
  IF s.ingreso_request_id = p_request_id OR s.fecha_ingreso_real = p_fecha THEN
    RETURN jsonb_build_object('id', s.id, 'replay', true);
  END IF;
  IF s.fecha_ingreso_real IS NOT NULL OR s.cargos_confirmados_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_INGRESO_INMUTABLE' USING ERRCODE = 'P0001';
  END IF;
  UPDATE public.almacenaje_servicios
     SET fecha_ingreso_real = p_fecha, ingreso_request_id = p_request_id, updated_at = now()
   WHERE id = s.id;
  INSERT INTO public.eventos_embarque (organization_id, embarque_id, tipo, descripcion, fecha)
    VALUES (
      s.organization_id,
      s.embarque_id,
      'Otro',
      'Ingreso confirmado en almacén proveedor',
      (p_fecha + time '12:00') AT TIME ZONE 'America/Mexico_City'
    );
  PERFORM public.registrar_bitacora(
    'embarques', 'almacenaje_ingreso_confirmado', s.embarque_id, '',
    jsonb_build_object('servicio_id', s.id, 'fecha_ingreso', p_fecha), s.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('id', s.id, 'fecha_ingreso_real', p_fecha, 'replay', false);
END $$;
--> statement-breakpoint

-- ============================================================================
-- 15. SQL-M1..M6 + RBAC-H2/M1/M3 + REVOKE anon en vistas
-- ============================================================================
CREATE OR REPLACE FUNCTION public.materializar_factura_retencion_garantia(p_garantia_id uuid) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_garantia record;
  v_emb public.embarques%ROWTYPE;
  v_uid uuid := auth.uid();
  v_naviera_nombre text;
  v_proveedor_id uuid;
  v_proveedor_nombre text;
  v_categoria_id uuid;
  v_folio text;
  v_factura_id uuid;
  v_fecha date;
  v_tc numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL';
  END IF;
  SELECT * INTO v_garantia
  FROM public.embarque_garantias_contenedor
  WHERE id = p_garantia_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_GARANTIA_NO_ENCONTRADA';
  END IF;
  IF v_garantia.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_garantia.organization_id) THEN
    RAISE EXCEPTION 'LC_GARANTIA_ORG_MISMATCH' USING ERRCODE = '42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    v_uid,
    ARRAY['admin','admin_org','operador','super_admin']::public.app_role[],
    v_garantia.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_ROL';
  END IF;
  IF v_garantia.estado <> 'retenido' THEN
    RAISE EXCEPTION 'LC_GARANTIA_NO_RETENIDA';
  END IF;
  IF v_garantia.proveedor_factura_id IS NOT NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_FACTURA_YA_MATERIALIZADA';
  END IF;
  IF COALESCE(v_garantia.monto_deposito_usd, 0) <= 0 THEN
    RAISE EXCEPTION 'LC_GARANTIA_MONTO_INVALIDO' USING ERRCODE = '22023';
  END IF;
  IF v_garantia.naviera_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_NAVIERA';
  END IF;
  SELECT * INTO v_emb
    FROM public.embarques
   WHERE id = v_garantia.embarque_id
     AND organization_id = v_garantia.organization_id
     AND deleted_at IS NULL
   FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_GARANTIA_EMBARQUE_NO_DISPONIBLE' USING ERRCODE = 'P0002';
  END IF;
  IF v_emb.estado::text = 'Cerrado' THEN
    RAISE EXCEPTION 'LC_EMBARQUE_CERRADO: el embarque está cerrado; reábrelo antes de materializar la retención.'
      USING ERRCODE = 'check_violation';
  END IF;
  v_fecha := public.fecha_negocio_mx();
  v_tc := COALESCE(NULLIF(public.tc_dof_moneda(v_fecha, 'USD'), 0), NULLIF(v_emb.tipo_cambio_usd, 0));
  IF v_tc IS NULL OR v_tc <= 1 OR v_tc::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'LC_GARANTIA_TC_REQUERIDO' USING ERRCODE = '22023';
  END IF;
  SELECT name INTO v_naviera_nombre FROM public.navieras WHERE id = v_garantia.naviera_id;
  SELECT id, nombre INTO v_proveedor_id, v_proveedor_nombre
  FROM public.proveedores
  WHERE organization_id = v_garantia.organization_id
    AND deleted_at IS NULL
    AND lower(nombre) = lower(v_naviera_nombre)
  LIMIT 1;
  IF v_proveedor_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_PROVEEDOR_NAVIERA';
  END IF;
  SELECT id INTO v_categoria_id
  FROM public.presupuesto_categorias
  WHERE organization_id = v_garantia.organization_id
    AND (lower(nombre) LIKE 'costo%' OR lower(nombre) LIKE '%cogs%')
  ORDER BY created_at ASC
  LIMIT 1;
  IF v_categoria_id IS NULL THEN
    SELECT id INTO v_categoria_id
    FROM public.presupuesto_categorias
    WHERE organization_id = v_garantia.organization_id
    ORDER BY created_at ASC
    LIMIT 1;
  END IF;
  IF v_categoria_id IS NULL THEN
    RAISE EXCEPTION 'LC_GARANTIA_SIN_CATEGORIA_PRESUPUESTO';
  END IF;
  v_folio := public.siguiente_folio_proveedor(v_garantia.organization_id);
  INSERT INTO public.proveedor_facturas (
    organization_id, proveedor_id, proveedor_nombre, embarque_id,
    folio_proveedor, fecha_emision, dias_credito,
    moneda, tipo_cambio_usd,
    subtotal, iva, retenciones, total,
    estado, notas, categoria_presupuesto_id, folio_interno, created_by
  ) VALUES (
    v_garantia.organization_id, v_proveedor_id, v_proveedor_nombre, v_garantia.embarque_id,
    'RET-GAR-' || substr(v_garantia.id::text, 1, 8),
    v_fecha, 0,
    'USD', v_tc,
    v_garantia.monto_deposito_usd, 0, 0, v_garantia.monto_deposito_usd,
    'Borrador',
    'Retención automática de garantía #' || v_garantia.id::text,
    v_categoria_id, v_folio, v_uid
  ) RETURNING id INTO v_factura_id;
  UPDATE public.embarque_garantias_contenedor
     SET proveedor_factura_id = v_factura_id,
         updated_at = now()
   WHERE id = v_garantia.id;
  RETURN v_factura_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._cerrar_embarque_confirmado(p_embarque_id uuid, p_forzar boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_emb embarques%ROWTYPE;
  v_uid uuid := auth.uid();
  v_validacion jsonb;
  v_snapshot jsonb;
  v_pnl jsonb;
  v_is_admin boolean;
  v_forzado boolean := false;
  v_automatico boolean := COALESCE(current_setting('app.cierre_automatico', true), 'off') = 'on';
  v_pago_recalc uuid;
  v_recalculadas int := 0;
BEGIN
  IF v_uid IS NULL AND NOT v_automatico THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  SELECT * INTO v_emb FROM embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND OR v_emb.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'Embarque no encontrado';
  END IF;
  v_is_admin :=
    NOT v_automatico AND
    public.has_any_role_in_org_exact(v_uid, ARRAY['admin','admin_org']::app_role[], v_emb.organization_id);
  IF NOT v_automatico AND (
    NOT public.rls_tenant_scope_ok(v_emb.organization_id)
    OR v_emb.organization_id IS DISTINCT FROM public.org_scope()
    OR NOT (
      v_is_admin OR
      public.has_any_role_in_org_exact(v_uid, ARRAY['gerente_operaciones','coordinador_logistico']::app_role[], v_emb.organization_id)
    )
  ) THEN
    RAISE EXCEPTION 'No autorizado para cerrar embarques. Esta acción es responsabilidad del coordinador logístico.';
  END IF;
  IF p_forzar AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Solo administración puede autorizar un cierre forzado' USING ERRCODE = '42501';
  END IF;
  IF v_emb.estado::text = 'Cerrado' THEN
    RAISE EXCEPTION 'El embarque ya está cerrado';
  END IF;
  IF v_emb.estado::text NOT IN ('Entregado','EIR','Por liquidar') THEN
    RAISE EXCEPTION 'Solo se pueden cerrar embarques en estado Entregado, EIR o Por liquidar (actual: %)', v_emb.estado::text;
  END IF;
  v_validacion := validar_cierre_embarque(p_embarque_id);
  IF NOT COALESCE((v_validacion->>'puede_cerrar')::boolean, false) THEN
    IF v_automatico THEN
      RAISE EXCEPTION 'LC_CIERRE_AUTOMATICO_NO_APLICA';
    ELSIF v_is_admin AND p_forzar THEN
      v_forzado := true;
    ELSE
      RAISE EXCEPTION 'Validaciones de cierre no satisfechas: %', v_validacion::text;
    END IF;
  END IF;
  BEGIN
    v_pnl := pnl_financiero_embarque(p_embarque_id);
  EXCEPTION WHEN OTHERS THEN
    v_pnl := '{}'::jsonb;
  END;
  v_snapshot := jsonb_build_object(
    'cerrado_at', now(),
    'cerrado_por', v_uid,
    'forzado_admin', v_forzado,
    'automatico', v_automatico,
    'pnl', v_pnl,
    'validaciones', v_validacion,
    'totales', public._totales_cierre_embarque(p_embarque_id, v_emb.organization_id)
  );
  PERFORM set_config('app.bypass_cierre','on', true);
  UPDATE embarques
     SET estado = 'Cerrado'::estado_embarque,
         cerrado_at = now(),
         cerrado_por = v_uid,
         cerrado_snapshot = v_snapshot,
         reabierto_at = NULL,
         reabierto_por = NULL,
         reabierto_motivo = NULL,
         updated_at = now()
   WHERE id = p_embarque_id;
  FOR v_pago_recalc IN
    SELECT pf.id
      FROM pagos_factura pf
      JOIN facturas f ON f.id = pf.factura_id
      JOIN comisiones_devengadas cd ON cd.pago_factura_id = pf.id
     WHERE f.embarque_id = p_embarque_id
       AND pf.deleted_at IS NULL
       AND cd.estado = 'Devengada'
       AND cd.nota IS NOT NULL
     ORDER BY pf.id
  LOOP
    BEGIN
      PERFORM public.calcular_comision_pago(v_pago_recalc);
      v_recalculadas := v_recalculadas + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'BL-09: recálculo de comisión del pago % falló: % %', v_pago_recalc, SQLSTATE, SQLERRM;
    END;
  END LOOP;
  UPDATE comisiones_devengadas
     SET definitiva = true,
         pnl_base = COALESCE((v_pnl->>'utilidad_mxn')::numeric, (v_pnl->>'utilidad')::numeric, 0),
         calculo_snapshot = v_pnl,
         updated_at = now()
   WHERE embarque_id = p_embarque_id;
  PERFORM set_config('app.bypass_cierre','off', true);
  INSERT INTO cierre_embarque_log(embarque_id, organization_id, accion, usuario_id, motivo, snapshot)
  VALUES (
    p_embarque_id,
    v_emb.organization_id,
    CASE WHEN v_forzado THEN 'cerrar_forzado'
         WHEN v_automatico THEN 'cerrar_automatico'
         ELSE 'cerrar' END,
    v_uid,
    CASE WHEN v_forzado THEN 'Cierre forzado por administrador con checklist incompleto'
         WHEN v_automatico THEN 'Cierre automático: se liquidó el último saldo por cobrar y por pagar'
         ELSE NULL END,
    v_snapshot
  );
  PERFORM public.registrar_bitacora(
    'embarques',
    CASE WHEN v_forzado THEN 'cerrar_embarque_forzado'
         WHEN v_automatico THEN 'cerrar_embarque_automatico'
         ELSE 'cerrar_embarque' END,
    p_embarque_id,
    COALESCE(v_emb.expediente, ''),
    v_snapshot,
    v_emb.organization_id,
    v_uid
  );
  RETURN jsonb_build_object('ok', true, 'forzado_admin', v_forzado, 'automatico', v_automatico,
                            'comisiones_recalculadas', v_recalculadas,
                            'snapshot', v_snapshot);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._cerrar_embarque_confirmado(uuid, boolean) FROM PUBLIC, anon, authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public._cerrar_embarque_confirmado(uuid, boolean) TO service_role;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.tg_liberar_folio_proveedor_factura() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_num      bigint;
  v_ultimo   bigint;
  v_max_vivo bigint;
BEGIN
  IF NEW.deleted_at IS NULL OR OLD.deleted_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  v_num := NULLIF(regexp_replace(COALESCE(NEW.folio_interno, ''), '\D', '', 'g'), '')::bigint;
  IF v_num IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT ultimo_numero
    INTO v_ultimo
    FROM public.folio_secuencias
   WHERE organization_id = NEW.organization_id
     AND tipo            = 'factura_proveedor'
   FOR UPDATE;
  IF NOT FOUND OR v_ultimo IS DISTINCT FROM v_num THEN
    RETURN NEW;
  END IF;
  SELECT COALESCE(
           MAX(NULLIF(regexp_replace(folio_interno, '\D', '', 'g'), '')::bigint),
           0
         )
    INTO v_max_vivo
    FROM public.proveedor_facturas
   WHERE organization_id = NEW.organization_id
     AND deleted_at IS NULL;
  UPDATE public.folio_secuencias
     SET ultimo_numero = v_max_vivo,
         updated_at    = now()
   WHERE organization_id = NEW.organization_id
     AND tipo            = 'factura_proveedor'
     AND ultimo_numero   = v_num
     AND ultimo_numero   > v_max_vivo;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.marcar_proforma_facturada(p_id uuid, p_folio text, p_fecha date, p_request_id uuid DEFAULT NULL::uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_cached jsonb;
  v_prof public.proformas%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sesión requerida' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_prof
    FROM public.proformas
   WHERE id = p_id
     AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Proforma no encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF v_prof.organization_id IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_prof.organization_id)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['super_admin','admin','admin_org','contador','tesorero','auxiliar_contable']::public.app_role[],
       v_prof.organization_id
     ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para marcar la proforma como facturada' USING ERRCODE = '42501';
  END IF;
  v_cached := public.idempotency_claim(p_request_id, 'marcar_proforma_facturada');
  IF v_cached IS NOT NULL THEN RETURN; END IF;
  IF v_prof.estado_proforma <> 'pendiente' OR v_prof.estado_cliente <> 'aceptada' THEN
    RAISE EXCEPTION 'LC_PROFORMA_NO_FACTURABLE: la proforma debe estar pendiente y aceptada por el cliente'
      USING ERRCODE = '23514';
  END IF;
  UPDATE public.proformas
     SET estado_proforma = 'facturada',
         folio_factura_externa = p_folio,
         fecha_facturacion = p_fecha,
         updated_at = now()
   WHERE id = p_id;
  PERFORM public.idempotency_store(p_request_id, jsonb_build_object('ok', true));
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.aprobar_nota_credito_proveedor(_nc_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_estado public.estado_nota_credito_proveedor;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  SELECT organization_id, estado
    INTO v_org, v_estado
    FROM public.proveedor_notas_credito
   WHERE id = _nc_id
     AND deleted_at IS NULL
   FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Nota de crédito no encontrada o no está en Borrador';
  END IF;
  IF v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(v_org)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['admin','admin_org','super_admin']::public.app_role[],
       v_org
     ) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
  END IF;
  IF v_estado <> 'Borrador' THEN
    RAISE EXCEPTION 'Nota de crédito no encontrada o no está en Borrador';
  END IF;
  UPDATE public.proveedor_notas_credito
  SET estado = 'Aprobada',
      aprobada_por = auth.uid(),
      aprobada_at = now(),
      updated_at = now()
  WHERE id = _nc_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_traspaso_bancario(p_cuenta_origen_id uuid, p_cuenta_destino_id uuid, p_fecha date, p_monto_origen numeric, p_tipo_cambio numeric DEFAULT NULL::numeric, p_comision numeric DEFAULT 0, p_concepto text DEFAULT ''::text, p_referencia text DEFAULT ''::text, p_client_request_id uuid DEFAULT NULL::uuid) RETURNS uuid
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid := public.org_scope();
  v_uid uuid := auth.uid();
  v_origen public.cuentas_bancarias%ROWTYPE;
  v_destino public.cuentas_bancarias%ROWTYPE;
  v_tc numeric;
  v_comision numeric := COALESCE(p_comision, 0);
  v_monto_destino numeric;
  v_folio text;
  v_org_eff uuid;
  v_id uuid;
  v_saldo_origen numeric;
  v_fecha_min_corte date;
  v_cta_lock uuid;
  v_concepto text := COALESCE(NULLIF(TRIM(p_concepto), ''), 'Traspaso entre cuentas propias');
BEGIN
  IF v_uid IS NULL OR v_org IS NULL OR NOT public.rls_tenant_scope_ok(v_org) THEN
    RAISE EXCEPTION 'LC_TRASPASO_SIN_ORG: no hay organización activa';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','tesorero','contador']::public.app_role[], v_org
  ) THEN
    RAISE EXCEPTION 'LC_TRASPASO_SIN_PERMISO: rol no autorizado para registrar traspasos' USING ERRCODE = '42501';
  END IF;
  IF p_cuenta_origen_id = p_cuenta_destino_id THEN
    RAISE EXCEPTION 'LC_TRASPASO_MISMA_CUENTA: la cuenta origen y destino deben ser distintas';
  END IF;
  IF p_monto_origen IS NULL
     OR p_monto_origen::text IN ('NaN','Infinity','-Infinity')
     OR p_monto_origen <= 0 THEN
    RAISE EXCEPTION 'LC_TRASPASO_MONTO_INVALIDO: el monto debe ser mayor a cero';
  END IF;
  IF v_comision::text IN ('NaN','Infinity','-Infinity') OR v_comision < 0 THEN
    RAISE EXCEPTION 'LC_TRASPASO_COMISION_INVALIDA: la comisión no puede ser negativa';
  END IF;
  IF p_tipo_cambio IS NOT NULL
     AND p_tipo_cambio::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'LC_TRASPASO_TC_REQUERIDO: el tipo de cambio debe ser un número finito positivo';
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'LC_TRASPASO_FECHA_REQUERIDA: captura la fecha del traspaso'
      USING ERRCODE = '22023';
  END IF;
  IF p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_TRASPASO_FECHA_FUTURA: la fecha del traspaso (%) no puede ser futura', p_fecha
      USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_origen FROM public.cuentas_bancarias WHERE id = p_cuenta_origen_id AND deleted_at IS NULL;
  SELECT * INTO v_destino FROM public.cuentas_bancarias WHERE id = p_cuenta_destino_id AND deleted_at IS NULL;
  IF v_origen.id IS NULL OR v_destino.id IS NULL THEN
    RAISE EXCEPTION 'LC_TRASPASO_CUENTA_INEXISTENTE: no se encontró alguna de las cuentas';
  END IF;
  IF v_origen.organization_id <> v_org OR v_destino.organization_id <> v_org THEN
    RAISE EXCEPTION 'LC_TRASPASO_ORG_DISTINTA: las cuentas pertenecen a otra organización';
  END IF;
  IF NOT v_origen.activa OR NOT v_destino.activa THEN
    RAISE EXCEPTION 'LC_TRASPASO_CUENTA_INACTIVA: ambas cuentas deben estar activas';
  END IF;
  v_fecha_min_corte := GREATEST(v_origen.fecha_saldo_inicial, v_destino.fecha_saldo_inicial);
  IF p_fecha < v_fecha_min_corte THEN
    RAISE EXCEPTION 'LC_TRASPASO_FECHA_ANTERIOR_CORTE: la fecha del traspaso (%) es anterior a la fecha de corte de saldo inicial de alguna cuenta (mínimo permitido: %). Corrige la fecha del traspaso o la fecha de corte de la cuenta.',
      p_fecha, v_fecha_min_corte
      USING ERRCODE = '22023';
  END IF;
  FOR v_cta_lock IN
    SELECT id FROM public.cuentas_bancarias
     WHERE id IN (p_cuenta_origen_id, p_cuenta_destino_id)
       AND deleted_at IS NULL
     ORDER BY id
  LOOP
    PERFORM public._lock_cuenta_bancaria(v_cta_lock);
  END LOOP;
  SELECT * INTO v_origen FROM public.cuentas_bancarias WHERE id = p_cuenta_origen_id AND deleted_at IS NULL;
  SELECT * INTO v_destino FROM public.cuentas_bancarias WHERE id = p_cuenta_destino_id AND deleted_at IS NULL;
  IF v_origen.id IS NULL OR v_destino.id IS NULL OR NOT v_origen.activa OR NOT v_destino.activa THEN
    RAISE EXCEPTION 'LC_TRASPASO_CUENTA_INACTIVA: ambas cuentas deben estar activas';
  END IF;
  IF v_origen.moneda = v_destino.moneda THEN
    v_tc := 1;
    v_monto_destino := ROUND(p_monto_origen, 2);
  ELSE
    IF p_tipo_cambio IS NULL OR p_tipo_cambio::text IN ('NaN','Infinity','-Infinity') OR p_tipo_cambio <= 0 THEN
      RAISE EXCEPTION 'LC_TRASPASO_TC_REQUERIDO: captura el tipo de cambio para un traspaso entre monedas distintas';
    END IF;
    v_tc := p_tipo_cambio;
    v_monto_destino := ROUND(p_monto_origen * v_tc, 2);
  END IF;
  v_saldo_origen := COALESCE(public.saldo_cuenta_bancaria(p_cuenta_origen_id), 0);
  IF ROUND(p_monto_origen, 2) + ROUND(v_comision, 2) > ROUND(v_saldo_origen, 2) + 0.005 THEN
    RAISE EXCEPTION 'LC_TRASPASO_SALDO_INSUFICIENTE: el saldo de la cuenta origen (%) no cubre el traspaso más la comisión (%).',
      ROUND(v_saldo_origen, 2), ROUND(p_monto_origen, 2) + ROUND(v_comision, 2)
      USING ERRCODE = '22023';
  END IF;
  v_org_eff := COALESCE(v_org, v_origen.organization_id);
  v_folio := public.siguiente_folio_traspaso(v_org_eff);
  INSERT INTO public.traspasos_bancarios(
    organization_id, folio, cuenta_origen_id, cuenta_destino_id, fecha,
    monto_origen, moneda_origen, monto_destino, moneda_destino,
    tipo_cambio, comision, concepto, referencia, created_by, client_request_id
  ) VALUES (
    v_org_eff, v_folio, p_cuenta_origen_id, p_cuenta_destino_id, p_fecha,
    ROUND(p_monto_origen, 2), v_origen.moneda, v_monto_destino, v_destino.moneda,
    v_tc, ROUND(v_comision, 2), v_concepto, COALESCE(p_referencia, ''), v_uid,
    p_client_request_id
  ) RETURNING id INTO v_id;
  INSERT INTO public.bbva_movimientos(
    organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
    cargo, abono, hash_dedupe, estado_conciliacion, conciliado_por, conciliado_at,
    importado_por, traspaso_id
  ) VALUES (
    COALESCE(v_org, v_origen.organization_id), p_cuenta_origen_id, p_fecha,
    v_concepto || ' → ' || v_destino.banco || ' ' || v_destino.alias, COALESCE(p_referencia, ''),
    ROUND(p_monto_origen, 2), 0, 'traspaso-' || v_id::text || '-origen',
    'Conciliado'::estado_conciliacion, v_uid, now(), v_uid, v_id
  );
  INSERT INTO public.bbva_movimientos(
    organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
    cargo, abono, hash_dedupe, estado_conciliacion, conciliado_por, conciliado_at,
    importado_por, traspaso_id
  ) VALUES (
    COALESCE(v_org, v_destino.organization_id), p_cuenta_destino_id, p_fecha,
    v_concepto || ' ← ' || v_origen.banco || ' ' || v_origen.alias, COALESCE(p_referencia, ''),
    0, v_monto_destino, 'traspaso-' || v_id::text || '-destino',
    'Conciliado'::estado_conciliacion, v_uid, now(), v_uid, v_id
  );
  IF ROUND(v_comision, 2) > 0 THEN
    INSERT INTO public.bbva_movimientos(
      organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
      cargo, abono, hash_dedupe, estado_conciliacion, conciliado_por, conciliado_at,
      importado_por, traspaso_id
    ) VALUES (
      COALESCE(v_org, v_origen.organization_id), p_cuenta_origen_id, p_fecha,
      'Comisión bancaria por traspaso ' || v_folio, COALESCE(p_referencia, ''),
      ROUND(v_comision, 2), 0, 'traspaso-' || v_id::text || '-comision',
      'Conciliado'::estado_conciliacion, v_uid, now(), v_uid, v_id
    );
  END IF;
  RETURN v_id;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cxp_aging_proveedores(p_org uuid DEFAULT NULL::uuid, p_fecha date DEFAULT CURRENT_DATE) RETURNS TABLE(proveedor_id uuid, proveedor_nombre text, moneda text, saldo_total numeric, vigente numeric, d_1_30 numeric, d_31_60 numeric, d_61_90 numeric, mas_90 numeric, num_facturas integer)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_caller_org uuid := public.current_user_org_id();
  v_org uuid;
  v_is_super boolean := public.has_role(auth.uid(), 'super_admin'::app_role);
BEGIN
  IF v_caller_org IS NULL AND NOT v_is_super THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: usuario sin organización activa' USING ERRCODE='42501';
  END IF;
  IF v_is_super THEN
    IF p_org IS NULL THEN
      RAISE EXCEPTION 'LC_ORG_REQUERIDA: selecciona una organización para ver este reporte' USING ERRCODE='42501';
    END IF;
    v_org := p_org;
  ELSIF p_org IS NOT NULL AND p_org IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: no puedes consultar el aging de otra organización' USING ERRCODE='42501';
  ELSE
    v_org := v_caller_org;
  END IF;
  IF NOT public.rls_tenant_scope_ok(v_org) THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: organización fuera del ámbito activo' USING ERRCODE='42501';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['super_admin','admin','admin_org','contador','auxiliar_contable','tesorero','gerente_visor','viewer']::public.app_role[],
    v_org
  ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para consultar antigüedad de CxP' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  WITH saldos AS (
    SELECT pf.proveedor_id,
           pf.proveedor_nombre,
           COALESCE(pf.moneda, 'MXN')::text AS moneda,
           pf.id AS factura_id,
           GREATEST(canon.saldo, 0) AS saldo,
           (p_fecha - COALESCE(pf.fecha_vencimiento, pf.fecha_emision))::int AS dias_vencido
      FROM public.proveedor_facturas pf
      JOIN public.v_proveedor_facturas_saldo canon ON canon.proveedor_factura_id = pf.id
     WHERE pf.deleted_at IS NULL
       AND NOT (pf.estado = 'Pagada' AND canon.saldo <= 0.01
                AND canon.pagado + canon.notas_credito_aplicadas > 0)
       AND pf.estado NOT IN ('Cancelada'::public.estado_proveedor_factura, 'Borrador'::public.estado_proveedor_factura)
       AND pf.estado_aprobacion <> 'rechazada'::public.estado_aprobacion_factura_proveedor
       AND (v_org IS NULL OR pf.organization_id = v_org)
  )
  SELECT s.proveedor_id,
         MAX(s.proveedor_nombre),
         s.moneda,
         SUM(s.saldo),
         SUM(CASE WHEN s.dias_vencido <= 0                       THEN s.saldo ELSE 0 END),
         SUM(CASE WHEN s.dias_vencido BETWEEN 1  AND 30           THEN s.saldo ELSE 0 END),
         SUM(CASE WHEN s.dias_vencido BETWEEN 31 AND 60           THEN s.saldo ELSE 0 END),
         SUM(CASE WHEN s.dias_vencido BETWEEN 61 AND 90           THEN s.saldo ELSE 0 END),
         SUM(CASE WHEN s.dias_vencido > 90                        THEN s.saldo ELSE 0 END),
         COUNT(*)::int
    FROM saldos s
   WHERE s.saldo > 0.005
   GROUP BY s.proveedor_id, s.moneda
   ORDER BY SUM(s.saldo) DESC;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._demora_autorizacion_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_new jsonb := to_jsonb(NEW);
  v_old jsonb;
  v_texto text := coalesce(v_new->>'concepto', v_new->>'descripcion');
  v_es boolean := public._es_concepto_demora(v_texto, NEW.origen);
  v_cambio boolean := false;
  v_reclasificada boolean;
  v_importe boolean;
BEGIN
  IF coalesce(current_setting('lc.demora_autorizacion', true), '') <> '1' THEN
    IF TG_OP = 'INSERT' THEN
      NEW.autorizada_por := NULL; NEW.autorizada_at := NULL; NEW.motivo_rechazo := NULL;
      NEW.autorizacion_estado := CASE WHEN v_es THEN 'pendiente' ELSE 'no_aplica' END;
      v_cambio := v_es AND NEW.deleted_at IS NULL;
    ELSE
      v_old := to_jsonb(OLD);
      IF OLD.autorizacion_estado = 'rechazada'
         AND OLD.deleted_at IS NOT NULL
         AND NEW.deleted_at IS NULL THEN
        RAISE EXCEPTION 'LC_DEMORA_RECHAZADA_NO_RESTAURABLE: una demora rechazada no puede restaurarse'
          USING ERRCODE = '23514';
      END IF;
      NEW.autorizacion_estado := OLD.autorizacion_estado; NEW.autorizada_por := OLD.autorizada_por;
      NEW.autorizada_at := OLD.autorizada_at; NEW.motivo_rechazo := OLD.motivo_rechazo;
      v_reclasificada := v_es IS DISTINCT FROM public._es_concepto_demora(
        coalesce(v_old->>'concepto', v_old->>'descripcion'), OLD.origen);
      v_importe := v_new->'monto' IS DISTINCT FROM v_old->'monto'
        OR v_new->'total' IS DISTINCT FROM v_old->'total'
        OR v_new->'cantidad' IS DISTINCT FROM v_old->'cantidad'
        OR v_new->'precio_unitario' IS DISTINCT FROM v_old->'precio_unitario'
        OR v_new->'moneda' IS DISTINCT FROM v_old->'moneda';
      IF (OLD.autorizacion_estado = 'no_aplica' AND v_es)
         OR (OLD.autorizacion_estado = 'autorizada' AND (v_importe OR v_reclasificada)) THEN
        NEW.autorizacion_estado := 'pendiente';
        NEW.autorizada_por := NULL; NEW.autorizada_at := NULL;
        v_cambio := NEW.deleted_at IS NULL;
        PERFORM public.registrar_bitacora('embarques', 'demora_requiere_revision', NEW.embarque_id, '',
          jsonb_build_object('tabla',TG_TABLE_NAME,'concepto_id',NEW.id,
            'cambio_clasificacion',v_reclasificada,'cambio_importe',v_importe), NEW.organization_id, auth.uid());
      END IF;
    END IF;
  END IF;
  IF NEW.autorizacion_estado IN ('pendiente','rechazada') AND NEW.deleted_at IS NULL THEN
    IF TG_TABLE_NAME = 'conceptos_venta' AND (v_new->>'proforma_id') IS NOT NULL
       AND (TG_OP = 'INSERT' OR (to_jsonb(OLD)->>'proforma_id') IS NULL) THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de proformarla'
        USING ERRCODE = 'P0001';
    END IF;
    IF TG_TABLE_NAME = 'conceptos_costo' AND v_new->>'estado_liquidacion' = 'Pagado'
       AND (TG_OP = 'INSERT' OR to_jsonb(OLD)->>'estado_liquidacion' IS DISTINCT FROM 'Pagado') THEN
      RAISE EXCEPTION 'LC_DEMORA_NO_AUTORIZADA: un administrador debe autorizar la demora antes de pagarla'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF v_cambio THEN
    PERFORM public._notificar_demora_por_autorizar(NEW.organization_id, NEW.embarque_id, v_texto);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.autorizar_demora(p_concepto_id uuid, p_tipo text, p_decision text, p_monto_revisado numeric, p_moneda_revisada text, p_revision timestamp with time zone, p_motivo text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid; v_estado text; v_emb uuid; v_monto numeric; v_moneda text; v_revision timestamptz;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
BEGIN
  IF p_tipo IS NULL OR p_tipo NOT IN ('costo','venta')
     OR p_decision IS NULL OR p_decision NOT IN ('autorizar','rechazar') THEN
    RAISE EXCEPTION 'LC_DEMORA_PARAMETROS: tipo o decisión inválidos' USING ERRCODE = '22023';
  END IF;
  IF p_tipo = 'costo' THEN
    SELECT organization_id, autorizacion_estado, embarque_id, monto, moneda, coalesce(updated_at, created_at)
      INTO v_org, v_estado, v_emb, v_monto, v_moneda, v_revision
      FROM public.conceptos_costo WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  ELSE
    SELECT organization_id, autorizacion_estado, embarque_id, total, moneda, coalesce(updated_at, created_at)
      INTO v_org, v_estado, v_emb, v_monto, v_moneda, v_revision
      FROM public.conceptos_venta WHERE id = p_concepto_id AND deleted_at IS NULL FOR UPDATE;
  END IF;
  IF v_org IS NULL OR v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.is_org_admin(auth.uid(), v_org) THEN
    RAISE EXCEPTION 'LC_DEMORA_SIN_PERMISO: sólo un administrador puede autorizar demoras' USING ERRCODE = '42501';
  END IF;
  IF v_estado <> 'pendiente' THEN
    RAISE EXCEPTION 'LC_DEMORA_NO_PENDIENTE: la demora ya no está pendiente de autorización' USING ERRCODE = 'P0001';
  END IF;
  IF p_monto_revisado IS DISTINCT FROM v_monto OR p_moneda_revisada IS DISTINCT FROM v_moneda
     OR p_revision IS DISTINCT FROM v_revision THEN
    RAISE EXCEPTION 'LC_DEMORA_CAMBIO: la demora cambió. Revisa el cargo actualizado antes de decidir.' USING ERRCODE = '40001';
  END IF;
  IF p_decision = 'rechazar' AND (v_motivo IS NULL OR length(v_motivo) NOT BETWEEN 5 AND 500) THEN
    RAISE EXCEPTION 'LC_DEMORA_MOTIVO: escribe un motivo de rechazo de 5 a 500 caracteres' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '1', true);
  IF p_tipo = 'costo' THEN
    UPDATE public.conceptos_costo SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END,
      deleted_by = CASE WHEN p_decision = 'rechazar' THEN auth.uid() ELSE deleted_by END
    WHERE id = p_concepto_id;
  ELSE
    UPDATE public.conceptos_venta SET
      autorizacion_estado = CASE WHEN p_decision = 'autorizar' THEN 'autorizada' ELSE 'rechazada' END,
      autorizada_por = auth.uid(), autorizada_at = now(),
      motivo_rechazo = CASE WHEN p_decision = 'rechazar' THEN v_motivo END,
      deleted_at = CASE WHEN p_decision = 'rechazar' THEN now() ELSE deleted_at END,
      deleted_by = CASE WHEN p_decision = 'rechazar' THEN auth.uid() ELSE deleted_by END
    WHERE id = p_concepto_id;
  END IF;
  PERFORM set_config('lc.demora_autorizacion', '', true);
  RETURN jsonb_build_object('id', p_concepto_id, 'embarque_id', v_emb, 'decision', p_decision);
END $$;
--> statement-breakpoint

-- RBAC-H2: incluir 'admin' junto a 'admin_org' en flujo de solicitudes de broker
DROP POLICY IF EXISTS crm_broker_solicitudes_select ON public.crm_broker_solicitudes;
--> statement-breakpoint
CREATE POLICY crm_broker_solicitudes_select ON public.crm_broker_solicitudes
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.crm_brokers b
       WHERE b.id = crm_broker_solicitudes.broker_id
         AND b.user_id = (SELECT auth.uid())
    )
    OR public.has_any_role_in_org(
      (SELECT auth.uid()),
      ARRAY['admin','admin_org','gerente_comercial','vendedor']::public.app_role[],
      organization_id
    )
  );
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.broker_solicitar_empresa(p_broker_id uuid, p_empresa_id uuid, p_rol_contacto text, p_relacion text, p_tiempo_cierre text) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE v public.crm_brokers%ROWTYPE; e public.crm_empresas%ROWTYPE; v_id uuid;
BEGIN
  v := public._broker_actual(p_broker_id);
  SELECT * INTO e FROM public.crm_empresas
   WHERE id = p_empresa_id AND organization_id = v.organization_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_CRM_EMPRESA_NO_ENCONTRADA' USING ERRCODE = 'P0002'; END IF;
  IF e.estado_crm = 'Cliente' OR e.cliente_id IS NOT NULL THEN RAISE EXCEPTION 'LC_BROKER_EMPRESA_ES_CLIENTE'; END IF;
  IF e.broker_id IS NOT NULL THEN RAISE EXCEPTION 'LC_BROKER_EMPRESA_YA_ASIGNADA'; END IF;
  IF EXISTS (SELECT 1 FROM public.crm_broker_solicitudes WHERE broker_id = v.id AND empresa_id = e.id AND estado = 'pendiente') THEN
    RAISE EXCEPTION 'LC_BROKER_SOLICITUD_PENDIENTE';
  END IF;
  INSERT INTO public.crm_broker_solicitudes (organization_id, broker_id, empresa_id, rol_contacto, relacion, tiempo_cierre)
  VALUES (v.organization_id, v.id, e.id, btrim(p_rol_contacto), btrim(p_relacion), btrim(p_tiempo_cierre))
  RETURNING id INTO v_id;
  INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
  SELECT DISTINCT v.organization_id, u.uid, 'broker_solicitud', 'Solicitud de broker',
         v.nombre || ' pide trabajar la empresa ' || e.nombre || '.', '/crm/brokers/solicitudes', 'crm_broker_solicitud', v_id
    FROM (
      SELECT om.user_id AS uid FROM public.organization_members om
       WHERE om.organization_id = v.organization_id AND om.role::text IN ('admin','admin_org','gerente_comercial')
      UNION
      SELECT op.vendedor_id FROM public.crm_oportunidad_empresa oe
        JOIN public.crm_oportunidades op ON op.id = oe.oportunidad_id AND op.deleted_at IS NULL
       WHERE oe.empresa_id = e.id AND op.vendedor_id IS NOT NULL
    ) u;
  RETURN v_id;
END $$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_broker_solicitudes_pendientes() RETURNS TABLE(id uuid, broker text, empresa_id uuid, empresa text, rol_contacto text, relacion text, tiempo_cierre text, created_at timestamp with time zone)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  SELECT s.id, b.nombre, e.id, e.nombre, s.rol_contacto, s.relacion, s.tiempo_cierre, s.created_at
    FROM public.crm_broker_solicitudes s
    JOIN public.crm_brokers b ON b.id = s.broker_id
    JOIN public.crm_empresas e ON e.id = s.empresa_id
   WHERE s.estado = 'pendiente' AND s.organization_id = public.org_scope()
     AND (public.has_any_role_in_org(auth.uid(), ARRAY['admin','admin_org','gerente_comercial']::public.app_role[], s.organization_id)
          OR EXISTS (SELECT 1 FROM public.crm_oportunidad_empresa oe
               JOIN public.crm_oportunidades op ON op.id = oe.oportunidad_id AND op.deleted_at IS NULL
              WHERE oe.empresa_id = s.empresa_id AND op.vendedor_id = auth.uid()))
   ORDER BY s.created_at LIMIT 200
$$;
--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_broker_resolver_solicitud(p_id uuid, p_autorizar boolean, p_motivo text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE s public.crm_broker_solicitudes%ROWTYPE; b public.crm_brokers%ROWTYPE; v_nombre text;
BEGIN
  SELECT * INTO s FROM public.crm_broker_solicitudes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR s.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_BROKER_SOLICITUD_NO_ENCONTRADA' USING ERRCODE = 'P0002';
  END IF;
  IF NOT (public.has_any_role_in_org(auth.uid(), ARRAY['admin','admin_org','gerente_comercial']::public.app_role[], s.organization_id)
    OR EXISTS (SELECT 1 FROM public.crm_oportunidad_empresa oe
      JOIN public.crm_oportunidades op ON op.id = oe.oportunidad_id AND op.deleted_at IS NULL
     WHERE oe.empresa_id = s.empresa_id AND op.vendedor_id = auth.uid())) THEN
    RAISE EXCEPTION 'LC_BROKER_RESOLVER_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  IF s.estado <> 'pendiente' THEN RAISE EXCEPTION 'LC_BROKER_SOLICITUD_YA_RESUELTA'; END IF;
  IF NOT p_autorizar AND length(btrim(coalesce(p_motivo, ''))) = 0 THEN RAISE EXCEPTION 'LC_BROKER_MOTIVO_REQUERIDO'; END IF;
  SELECT * INTO b FROM public.crm_brokers WHERE id = s.broker_id;
  IF p_autorizar THEN
    PERFORM set_config('lc.crm_broker_assign', '1', true);
    UPDATE public.crm_empresas SET broker_id = s.broker_id
     WHERE id = s.empresa_id AND broker_id IS NULL AND deleted_at IS NULL
       AND estado_crm <> 'Cliente' AND cliente_id IS NULL
    RETURNING nombre INTO v_nombre;
    PERFORM set_config('lc.crm_broker_assign', '', true);
    IF v_nombre IS NULL THEN RAISE EXCEPTION 'LC_BROKER_EMPRESA_YA_ASIGNADA'; END IF;
    UPDATE public.crm_broker_solicitudes SET estado = 'rechazada', motivo = 'Otro broker fue autorizado',
           resuelto_por = auth.uid(), resuelto_at = now()
     WHERE empresa_id = s.empresa_id AND estado = 'pendiente' AND id <> s.id;
  ELSE
    SELECT nombre INTO v_nombre FROM public.crm_empresas WHERE id = s.empresa_id;
  END IF;
  UPDATE public.crm_broker_solicitudes
     SET estado = CASE WHEN p_autorizar THEN 'autorizada' ELSE 'rechazada' END,
         motivo = nullif(btrim(coalesce(p_motivo, '')), ''), resuelto_por = auth.uid(), resuelto_at = now()
   WHERE id = s.id;
  IF b.user_id IS NOT NULL THEN
    INSERT INTO public.notificaciones_internas (organization_id, usuario_id, tipo, titulo, mensaje, enlace, entidad_tipo, entidad_id)
    VALUES (s.organization_id, b.user_id, 'broker_solicitud',
            CASE WHEN p_autorizar THEN 'Solicitud autorizada' ELSE 'Solicitud rechazada' END,
            'Tu solicitud para ' || v_nombre || CASE WHEN p_autorizar THEN ' fue autorizada.' ELSE ' fue rechazada: ' || btrim(p_motivo) END,
            '/broker', 'crm_broker_solicitud', s.id);
  END IF;
END $$;
--> statement-breakpoint

-- RBAC-M1: interruptor IVA frontera 8% por organización
CREATE OR REPLACE FUNCTION public.set_iva_frontera_habilitada(p_org uuid, p_habilitada boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sesión requerida' USING ERRCODE = '42501';
  END IF;
  IF p_org IS NULL OR p_habilitada IS NULL THEN
    RAISE EXCEPTION 'LC_ORG_REQUERIDA: falta la organización o el valor del interruptor' USING ERRCODE = '22023';
  END IF;
  IF p_org IS DISTINCT FROM public.org_scope()
     OR NOT public.rls_tenant_scope_ok(p_org)
     OR NOT public.has_any_role_in_org_exact(
       auth.uid(),
       ARRAY['super_admin','admin','admin_org','contador']::public.app_role[],
       p_org
     ) THEN
    RAISE EXCEPTION 'LC_FORBIDDEN: sin permiso para modificar el estímulo de IVA fronterizo' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.configuracion (organization_id, categoria, clave, valor, descripcion, updated_at)
  VALUES (
    p_org,
    'facturacion',
    'iva_frontera_habilitado',
    to_jsonb(p_habilitada),
    'Habilita la tasa de IVA 8% de región fronteriza',
    now()
  )
  ON CONFLICT (organization_id, categoria, clave)
  DO UPDATE SET valor = EXCLUDED.valor, updated_at = now();
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.set_iva_frontera_habilitada(uuid, boolean) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.set_iva_frontera_habilitada(uuid, boolean) TO authenticated, service_role;
--> statement-breakpoint

-- RBAC-M3: lectura de configuración de una organización exclusiva de super_admin
CREATE OR REPLACE FUNCTION public.fn_admin_org_config(p_org uuid) RETURNS SETOF public.configuracion
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'super_admin'::public.app_role) THEN
    RAISE EXCEPTION 'LC_SOLO_SUPER_ADMIN: configuración de plataforma restringida' USING ERRCODE = '42501';
  END IF;
  IF p_org IS NULL THEN
    RAISE EXCEPTION 'LC_ORG_REQUERIDA: falta la organización' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  SELECT c.*
    FROM public.configuracion c
   WHERE c.organization_id = p_org
   ORDER BY c.categoria, c.clave;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.fn_admin_org_config(uuid) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.fn_admin_org_config(uuid) TO authenticated, service_role;
--> statement-breakpoint

-- Revocar SELECT de anon sobre vistas operativas/financieras
REVOKE SELECT ON public.costeo_tarifas_vigentes_v, public.cxp_alertas_vencimiento, public.v_pagos_rep_pendientes, public.v_proforma_factura_link, public.v_saldos_cuentas_bancarias FROM anon;
