-- Aprobación previa al pago de comisiones (internas y de brokers).
-- Gerencia o Administración revisa y aprueba cada liquidación; sin esa
-- aprobación ninguna de las dos rutas de pago registra el pago.

ALTER TABLE public.liquidaciones_comision
  ADD COLUMN IF NOT EXISTS aprobada_at timestamptz,
  ADD COLUMN IF NOT EXISTS aprobada_por uuid;
ALTER TABLE public.liquidaciones_comision
  ADD CONSTRAINT liquidaciones_comision_aprobacion_chk
  CHECK ((aprobada_at IS NULL) = (aprobada_por IS NULL));

ALTER TABLE public.liquidaciones_broker
  ADD COLUMN IF NOT EXISTS aprobada_at timestamptz,
  ADD COLUMN IF NOT EXISTS aprobada_por uuid;
ALTER TABLE public.liquidaciones_broker
  ADD CONSTRAINT liquidaciones_broker_aprobacion_chk
  CHECK ((aprobada_at IS NULL) = (aprobada_por IS NULL));

COMMENT ON COLUMN public.liquidaciones_comision.aprobada_at IS 'Momento en que Gerencia o Administración aprobó la liquidación; requisito para pagarla.';
COMMENT ON COLUMN public.liquidaciones_broker.aprobada_at IS 'Momento en que Gerencia comercial o Administración aprobó la liquidación; requisito para pagarla.';

-- ── Comisiones internas: aprobar ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.aprobar_liquidacion_comision(p_liquidacion_id uuid)
 RETURNS public.liquidaciones_comision
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.liquidaciones_comision;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_row FROM public.liquidaciones_comision
  WHERE id = p_liquidacion_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_NO_EXISTE: La liquidación no existe.';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_row.organization_id)
     OR v_row.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_OTRA_ORG: La liquidación pertenece a otra organización.';
  END IF;

  -- Rol POR MEMBRESÍA en la org dueña: administración o gerencia.
  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','gerente_comercial','gerente_operaciones']::public.app_role[],
       v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_APROBAR_SIN_ROL: Sólo gerencia o administración pueden aprobar liquidaciones.'
      USING ERRCODE = '42501';
  END IF;

  IF v_row.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_CANCELADA: La liquidación está cancelada; genera una nueva.'
      USING ERRCODE = '42501';
  END IF;

  IF v_row.fecha_pago IS NOT NULL OR v_row.estado = 'Pagada' THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_YA_PAGADA: Esta liquidación ya tiene un pago registrado el %.', v_row.fecha_pago
      USING ERRCODE = '42501';
  END IF;

  -- Idempotencia: una liquidación ya aprobada conserva su primera aprobación.
  IF v_row.aprobada_at IS NOT NULL THEN
    RETURN v_row;
  END IF;

  UPDATE public.liquidaciones_comision
     SET aprobada_at = now(),
         aprobada_por = v_uid,
         updated_at = now()
   WHERE id = p_liquidacion_id
     AND estado = 'Generada'
     AND aprobada_at IS NULL
  RETURNING * INTO v_row;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''), 'aprobar_liquidacion_comision', 'comisiones',
            v_row.id, 'Liquidación ' || v_row.periodo,
            jsonb_build_object('total_mxn', v_row.total_mxn, 'vendedora_id', v_row.vendedora_id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en aprobar_liquidacion_comision: % %', SQLSTATE, SQLERRM;
  END;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.aprobar_liquidacion_comision(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.aprobar_liquidacion_comision(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.aprobar_liquidacion_comision(uuid) TO authenticated, service_role;

-- ── Comisiones internas: el pago exige la aprobación ────────────────────────
CREATE OR REPLACE FUNCTION public.registrar_pago_liquidacion(p_liquidacion_id uuid, p_fecha_pago date, p_metodo_pago text, p_referencia text DEFAULT NULL::text, p_notas text DEFAULT NULL::text)
 RETURNS public.liquidaciones_comision
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.liquidaciones_comision;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  -- YG-02: primero la fila (con candado), después la autorización por org.
  SELECT * INTO v_row FROM public.liquidaciones_comision
  WHERE id = p_liquidacion_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_NO_EXISTE: La liquidación no existe.';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_row.organization_id)
     OR v_row.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_OTRA_ORG: La liquidación pertenece a otra organización.';
  END IF;

  -- YG-02: rol financiero POR MEMBRESÍA en la org dueña de la liquidación,
  -- lista exacta {admin, admin_org, super_admin, contador, tesorero}.
  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[],
       v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_SIN_ROL: Sólo administración, contabilidad o tesorería pueden pagar liquidaciones.'
      USING ERRCODE = '42501';
  END IF;

  IF v_row.estado = 'Cancelada' THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_CANCELADA: La liquidación está cancelada; genera una nueva.'
      USING ERRCODE = '42501';
  END IF;

  IF v_row.fecha_pago IS NOT NULL OR v_row.estado = 'Pagada' THEN
    -- B-3 · Idempotencia: un reintento con los MISMOS datos (fecha, método y,
    -- cuando se envía, referencia) devuelve la fila ya pagada en lugar de
    -- fallar. No se re-escribe nada ni se duplica la bitácora.
    IF v_row.fecha_pago IS NOT DISTINCT FROM p_fecha_pago
       AND COALESCE(btrim(v_row.metodo_pago), '') = COALESCE(btrim(p_metodo_pago), '')
       AND (p_referencia IS NULL
            OR COALESCE(btrim(v_row.referencia), '') = COALESCE(btrim(p_referencia), '')) THEN
      RETURN v_row;
    END IF;

    RAISE EXCEPTION 'LC_LIQUIDACION_YA_PAGADA: Esta liquidación ya tiene un pago registrado el %.', v_row.fecha_pago
      USING ERRCODE = '42501';
  END IF;

  -- Aprobación previa: Gerencia o Administración revisa antes de pagar.
  IF v_row.aprobada_at IS NULL THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_SIN_APROBAR: Gerencia o Administración debe revisar y aprobar la liquidación antes de pagarla.'
      USING ERRCODE = '42501';
  END IF;

  IF p_fecha_pago IS NULL OR p_fecha_pago > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_FECHA_FUTURA: La fecha del pago no puede ser futura.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.liquidaciones_comision
     SET fecha_pago = p_fecha_pago,
         metodo_pago = p_metodo_pago,
         referencia = COALESCE(p_referencia, referencia),
         notas = COALESCE(p_notas, notas),
         estado = 'Pagada',
         updated_at = now()
   WHERE id = p_liquidacion_id
     AND fecha_pago IS NULL
     AND estado = 'Generada'
     AND aprobada_at IS NOT NULL
  RETURNING * INTO v_row;

  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_YA_PAGADA: Esta liquidación ya tiene un pago registrado.'
      USING ERRCODE = '42501';
  END IF;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''), 'registrar_pago_liquidacion', 'comisiones',
            v_row.id, 'Liquidación ' || v_row.periodo,
            jsonb_build_object('fecha_pago', p_fecha_pago, 'metodo_pago', p_metodo_pago,
                               'total_mxn', v_row.total_mxn));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en registrar_pago_liquidacion: % %', SQLSTATE, SQLERRM;
  END;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_pago_liquidacion(uuid, date, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registrar_pago_liquidacion(uuid, date, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_liquidacion(uuid, date, text, text, text) TO authenticated, service_role;

-- ── Comisiones de brokers: aprobar ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.crm_aprobar_liquidacion_broker(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_org uuid := public.org_scope(); v_uid uuid := auth.uid(); v_liq public.liquidaciones_broker%ROWTYPE; v_email text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_any_role_in_org(v_uid, ARRAY['admin_org','gerente_comercial']::public.app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_APROBAR_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_liq FROM public.liquidaciones_broker
    WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_NO_PENDIENTE'; END IF;
  IF v_liq.aprobada_at IS NOT NULL THEN RETURN; END IF;
  UPDATE public.liquidaciones_broker SET aprobada_at = now(), aprobada_por = v_uid, updated_at = now()
   WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente' AND aprobada_at IS NULL;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_org, v_uid, COALESCE(v_email,''), 'aprobar_liquidacion_broker', 'comisiones',
            v_liq.id, 'Liquidación de broker ' || v_liq.periodo,
            jsonb_build_object('total_mxn', v_liq.total_mxn, 'broker_id', v_liq.broker_id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en crm_aprobar_liquidacion_broker: % %', SQLSTATE, SQLERRM;
  END;
END $function$;

REVOKE ALL ON FUNCTION public.crm_aprobar_liquidacion_broker(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crm_aprobar_liquidacion_broker(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.crm_aprobar_liquidacion_broker(uuid) TO authenticated, service_role;

-- ── Comisiones de brokers: el pago exige la aprobación ──────────────────────
CREATE OR REPLACE FUNCTION public.crm_pagar_liquidacion_broker(p_id uuid, p_fecha date, p_referencia text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_org uuid := public.org_scope(); v_liq public.liquidaciones_broker%ROWTYPE; v_valida boolean;
BEGIN
  IF NOT public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero']::public.app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_BROKER_LIQUIDAR_NO_AUTORIZADO' USING ERRCODE = '42501';
  END IF;
  IF p_fecha IS NULL OR length(btrim(coalesce(p_referencia, ''))) = 0 THEN RAISE EXCEPTION 'LC_BROKER_PAGO_DATOS'; END IF;
  SELECT * INTO v_liq FROM public.liquidaciones_broker
    WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_NO_PENDIENTE'; END IF;
  SELECT count(*) > 0 AND sum(p.comision_mxn) = v_liq.total_mxn AND v_liq.total_mxn > 0
         AND bool_and(p.estado = 'Liquidada' AND p.organization_id = v_org AND p.broker_id = v_liq.broker_id)
    INTO v_valida FROM (
      SELECT comision_mxn, estado, organization_id, broker_id FROM public.comisiones_broker
      WHERE liquidacion_id = p_id ORDER BY id FOR UPDATE
    ) p;
  IF v_valida IS NOT TRUE THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_REVISAR'; END IF;
  IF v_liq.aprobada_at IS NULL THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_SIN_APROBAR'; END IF;
  UPDATE public.liquidaciones_broker SET estado = 'Pagado', fecha_pago = p_fecha, referencia = btrim(p_referencia), updated_at = now()
   WHERE id = p_id AND organization_id = v_org AND estado = 'Pendiente' AND aprobada_at IS NOT NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'LC_BROKER_LIQUIDACION_NO_PENDIENTE'; END IF;
END $function$;

-- ── Brokers: la bandeja de liquidaciones informa si ya está aprobada ────────
DROP FUNCTION public.crm_brokers_liquidaciones_revision(uuid);
CREATE FUNCTION public.crm_brokers_liquidaciones_revision(p_org uuid)
 RETURNS TABLE(id uuid, broker_id uuid, broker text, periodo text, total_mxn numeric, estado text, revision boolean, recuperar_mxn numeric, aprobada boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT l.id, l.broker_id, b.nombre::text, l.periodo::text, l.total_mxn, l.estado::text,
         (count(c.id) = 0 OR l.total_mxn <= 0 OR sum(c.comision_mxn) IS DISTINCT FROM l.total_mxn OR bool_or(c.estado <> 'Liquidada')),
         coalesce(sum(c.comision_mxn) FILTER (WHERE c.estado = 'Por recuperar' AND l.estado = 'Pagado'), 0),
         (l.aprobada_at IS NOT NULL)
    FROM public.liquidaciones_broker l
    JOIN public.crm_brokers b ON b.id = l.broker_id AND b.organization_id = l.organization_id
    LEFT JOIN public.comisiones_broker c ON c.liquidacion_id = l.id AND c.organization_id = l.organization_id AND c.broker_id = l.broker_id
   WHERE l.organization_id = p_org AND p_org = public.org_scope()
     AND public.has_any_role_in_org(auth.uid(), ARRAY['admin_org','contador','tesorero','gerente_comercial']::public.app_role[], p_org)
   GROUP BY l.id, b.nombre
  HAVING l.estado = 'Pendiente' OR (l.estado = 'Pagado' AND bool_or(c.estado = 'Por recuperar'))
   ORDER BY l.created_at, l.id
$function$;

REVOKE ALL ON FUNCTION public.crm_brokers_liquidaciones_revision(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crm_brokers_liquidaciones_revision(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.crm_brokers_liquidaciones_revision(uuid) TO authenticated, service_role;
