-- Cartas encomienda: catálogo de agentes aduanales por organización y los tres
-- datos del embarque que la carta necesita (agente aduanal, buque y viaje).
CREATE TABLE public.agentes_aduanales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT,
  nombre_completo text NOT NULL CHECK (btrim(nombre_completo) <> ''),
  patente text NOT NULL CHECK (patente ~ '^[0-9]{4}$'),
  activo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT agentes_aduanales_org_patente_key UNIQUE (organization_id, patente)
);
--> statement-breakpoint
ALTER TABLE public.agentes_aduanales ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON public.agentes_aduanales FROM PUBLIC, anon;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.agentes_aduanales TO authenticated;
--> statement-breakpoint
GRANT ALL ON public.agentes_aduanales TO service_role;
--> statement-breakpoint
CREATE TRIGGER trg_agentes_aduanales_updated_at BEFORE UPDATE ON public.agentes_aduanales
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
--> statement-breakpoint
CREATE POLICY "Scope tenant activo super admin" ON public.agentes_aduanales AS RESTRICTIVE FOR ALL TO authenticated
  USING ((NOT (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))) OR public.rls_tenant_scope_ok(organization_id))
  WITH CHECK ((NOT (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))) OR public.rls_tenant_scope_ok(organization_id));
--> statement-breakpoint
CREATE POLICY agentes_aduanales_leer ON public.agentes_aduanales FOR SELECT TO authenticated
  USING (
    organization_id IN (SELECT m.organization_id FROM public.organization_members m WHERE m.user_id = (SELECT auth.uid()))
    OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  );
--> statement-breakpoint
CREATE POLICY agentes_aduanales_crear ON public.agentes_aduanales FOR INSERT TO authenticated
  WITH CHECK (
    organization_id IN (SELECT m.organization_id FROM public.organization_members m
      WHERE m.user_id = (SELECT auth.uid()) AND m.role = ANY (ARRAY['admin'::public.app_role, 'admin_org'::public.app_role, 'gerente_operaciones'::public.app_role, 'ejecutivo_pricing'::public.app_role, 'operador'::public.app_role, 'coordinador_logistico'::public.app_role]))
    OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  );
--> statement-breakpoint
CREATE POLICY agentes_aduanales_editar ON public.agentes_aduanales FOR UPDATE TO authenticated
  USING (
    organization_id IN (SELECT m.organization_id FROM public.organization_members m
      WHERE m.user_id = (SELECT auth.uid()) AND m.role = ANY (ARRAY['admin'::public.app_role, 'admin_org'::public.app_role, 'gerente_operaciones'::public.app_role, 'ejecutivo_pricing'::public.app_role, 'operador'::public.app_role, 'coordinador_logistico'::public.app_role]))
    OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  )
  WITH CHECK (
    organization_id IN (SELECT m.organization_id FROM public.organization_members m
      WHERE m.user_id = (SELECT auth.uid()) AND m.role = ANY (ARRAY['admin'::public.app_role, 'admin_org'::public.app_role, 'gerente_operaciones'::public.app_role, 'ejecutivo_pricing'::public.app_role, 'operador'::public.app_role, 'coordinador_logistico'::public.app_role]))
    OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
  );
--> statement-breakpoint
ALTER TABLE public.embarques
  ADD COLUMN agente_aduanal_id uuid REFERENCES public.agentes_aduanales(id) ON DELETE RESTRICT,
  ADD COLUMN buque text,
  ADD COLUMN viaje text;
--> statement-breakpoint
CREATE INDEX embarques_agente_aduanal_id_idx ON public.embarques (agente_aduanal_id) WHERE agente_aduanal_id IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER trg_org_embarques_agente_aduanal_id BEFORE INSERT OR UPDATE OF agente_aduanal_id, organization_id ON public.embarques
  FOR EACH ROW EXECUTE FUNCTION public._assert_padre_misma_org('agente_aduanal_id', 'agentes_aduanales');
--> statement-breakpoint
-- Hoja membretada y firma del representante legal: archivos privados por organización.
CREATE POLICY membretes_leer ON storage.objects FOR SELECT TO authenticated
  USING (
    bucket_id = 'membretes'
    AND (
      (storage.foldername(name))[1] IN (SELECT m.organization_id::text FROM public.organization_members m
        WHERE m.user_id = (SELECT auth.uid()) AND m.role = ANY (ARRAY['admin'::public.app_role, 'admin_org'::public.app_role, 'gerente_operaciones'::public.app_role, 'ejecutivo_pricing'::public.app_role, 'operador'::public.app_role, 'coordinador_logistico'::public.app_role]))
      OR ((SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
          AND (storage.foldername(name))[1] = (SELECT public.org_scope())::text)
    )
  );
--> statement-breakpoint
-- Las tres funciones siguientes parten de la definición viva; sólo agregan
-- agente_aduanal_id, buque y viaje.
CREATE OR REPLACE FUNCTION public.crear_embarque_completo(p_embarque jsonb, p_conceptos_venta jsonb DEFAULT '[]'::jsonb, p_conceptos_costo jsonb DEFAULT '[]'::jsonb, p_documentos jsonb DEFAULT '[]'::jsonb, p_request_id uuid DEFAULT NULL::uuid, p_contenedores jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  nuevo_id uuid := gen_random_uuid();
  v_org_id uuid; v_resp jsonb;
  v_cot_id uuid;
  v_cot public.cotizaciones;
  v_aprobada jsonb;
  cv jsonb; cc jsonb; doc jsonb; ct jsonb;
BEGIN
  PERFORM public._assert_medidas_embarque(p_embarque);
  v_org_id := current_user_org_id();
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'No organization context for caller'; END IF;
  PERFORM public._assert_writer(v_org_id);
  v_cot_id := NULLIF(p_embarque->>'cotizacion_id','')::uuid;
  PERFORM public._assert_relaciones_embarque(
    v_org_id,
    NULLIF(p_embarque->>'cliente_id','')::uuid,
    v_cot_id,
    p_conceptos_costo
  );
  v_resp := public.idempotency_claim(p_request_id, 'crear_embarque_completo');
  IF v_resp IS NOT NULL THEN RETURN v_resp; END IF;
  PERFORM public._assert_cotizacion_convertible(v_cot_id, v_org_id);
  SELECT * INTO v_cot FROM public.cotizaciones WHERE id = v_cot_id;
  IF v_cot.evaluacion_fiscal IS NOT NULL THEN
    -- El alta por formulario debe copiar la misma venta que la conversión.
    IF v_cot.evaluacion_fiscal->>'estado' IS DISTINCT FROM 'confirmado'
      OR v_cot.cliente_id IS DISTINCT FROM NULLIF(p_embarque->>'cliente_id','')::uuid
      OR (public._evaluar_documento_isr_resico(v_org_id, v_cot.cliente_id, v_cot.conceptos_venta)->'conceptos')
        IS DISTINCT FROM v_cot.conceptos_venta THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(p_conceptos_venta) IS DISTINCT FROM 'array'
      OR jsonb_array_length(p_conceptos_venta) <> jsonb_array_length(v_cot.conceptos_venta)
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_conceptos_venta) c
        GROUP BY c->>'cotizacion_concepto_origen_id' HAVING count(*) > 1
      ) THEN
      RAISE EXCEPTION 'LC_ISR_LINAJE_INVALIDO' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NULLIF(p_embarque->>'tarifa_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = (p_embarque->>'tarifa_id')::uuid AND t.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_TARIFA_INVALIDA: la tarifa no pertenece a tu organización'
      USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO embarques (
    id, expediente, estado, cliente_id, cliente_nombre, modo, tipo,
    shipper, consignatario, incoterm, descripcion_mercancia,
    peso_kg, volumen_m3, piezas,
    puerto_origen, puerto_destino, naviera, agente, naviera_id, agente_id,
    bl_master, bl_house, tipo_servicio, contenedor, tipo_contenedor,
    agente_aduanal_id, buque, viaje,
    aeropuerto_origen, aeropuerto_destino, aerolinea,
    mawb, hawb, ciudad_origen, ciudad_destino,
    transportista, carta_porte, etd, eta,
    tipo_cambio_usd, tipo_cambio_eur,
    tipo_carga, msds_archivo, operador, organization_id, cotizacion_id,
    tarifa_id, carta_garantia, dias_libres_destino, dias_almacenaje,
    seguro, valor_seguro_usd, notas
  ) VALUES (
    nuevo_id, NULLIF(p_embarque->>'expediente', ''), 'Borrador'::estado_embarque, (p_embarque->>'cliente_id')::uuid,
    COALESCE(p_embarque->>'cliente_nombre',''),
    (p_embarque->>'modo')::modo_transporte, (p_embarque->>'tipo')::tipo_operacion,
    COALESCE(p_embarque->>'shipper',''), COALESCE(p_embarque->>'consignatario',''),
    COALESCE((p_embarque->>'incoterm')::incoterm,'FOB'),
    COALESCE(p_embarque->>'descripcion_mercancia',''),
    COALESCE((p_embarque->>'peso_kg')::numeric,0),
    COALESCE((p_embarque->>'volumen_m3')::numeric,0),
    COALESCE((p_embarque->>'piezas')::int,0),
    p_embarque->>'puerto_origen', p_embarque->>'puerto_destino',
    p_embarque->>'naviera', p_embarque->>'agente',
    NULLIF(p_embarque->>'naviera_id','')::uuid, NULLIF(p_embarque->>'agente_id','')::uuid,
    p_embarque->>'bl_master', p_embarque->>'bl_house',
    CASE WHEN p_embarque->>'tipo_servicio' IS NOT NULL THEN (p_embarque->>'tipo_servicio')::tipo_servicio_maritimo END,
    p_embarque->>'contenedor', p_embarque->>'tipo_contenedor',
    NULLIF(p_embarque->>'agente_aduanal_id','')::uuid,
    NULLIF(btrim(p_embarque->>'buque'),''), NULLIF(btrim(p_embarque->>'viaje'),''),
    p_embarque->>'aeropuerto_origen', p_embarque->>'aeropuerto_destino',
    p_embarque->>'aerolinea', p_embarque->>'mawb', p_embarque->>'hawb',
    p_embarque->>'ciudad_origen', p_embarque->>'ciudad_destino',
    p_embarque->>'transportista', p_embarque->>'carta_porte',
    CASE WHEN p_embarque->>'etd' IS NOT NULL THEN (p_embarque->>'etd')::date END,
    CASE WHEN p_embarque->>'eta' IS NOT NULL THEN (p_embarque->>'eta')::date END,
    NULLIF(NULLIF(p_embarque->>'tipo_cambio_usd','')::numeric, 0),
    NULLIF(NULLIF(p_embarque->>'tipo_cambio_eur','')::numeric, 0),
    COALESCE(p_embarque->>'tipo_carga','Carga General'),
    p_embarque->>'msds_archivo', COALESCE(p_embarque->>'operador',''),
    v_org_id,
    v_cot_id,
    NULLIF(p_embarque->>'tarifa_id', '')::uuid,
    COALESCE((p_embarque->>'carta_garantia')::boolean, false),
    COALESCE((p_embarque->>'dias_libres_destino')::integer, 0),
    COALESCE((p_embarque->>'dias_almacenaje')::integer, 0),
    COALESCE((p_embarque->>'seguro')::boolean, false),
    NULLIF(p_embarque->>'valor_seguro_usd', '')::numeric,
    NULLIF(p_embarque->>'notas', '')
  );
  FOR cv IN SELECT * FROM jsonb_array_elements(p_conceptos_venta) LOOP
    IF COALESCE((cv->>'tasa_ret_iva')::numeric, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_ISR_RETENCION_NO_SOPORTADA' USING ERRCODE = '22023';
    END IF;
    IF v_cot.evaluacion_fiscal IS NOT NULL THEN
      SELECT c INTO v_aprobada FROM jsonb_array_elements(v_cot.conceptos_venta) c
        WHERE c->>'id' = cv->>'cotizacion_concepto_origen_id';
      IF v_aprobada IS NULL
        OR (cv->>'descripcion', (cv->>'cantidad')::numeric, (cv->>'precio_unitario')::numeric,
            cv->>'moneda', NULLIF(cv->>'tipo_iva', ''))
          IS DISTINCT FROM
           (v_aprobada->>'descripcion', (v_aprobada->>'cantidad')::numeric,
            (v_aprobada->>'precio_unitario')::numeric, v_aprobada->>'moneda', v_aprobada->>'tipo_iva') THEN
        RAISE EXCEPTION 'LC_ISR_LINAJE_INVALIDO' USING ERRCODE = '23514';
      END IF;
      cv := v_aprobada || jsonb_build_object(
        'total', round((v_aprobada->>'cantidad')::numeric * (v_aprobada->>'precio_unitario')::numeric, 2)
      );
    END IF;
    INSERT INTO conceptos_venta (embarque_id, descripcion, cantidad, precio_unitario, moneda, total,
                                 aplica_iva, tasa_iva_aplicada, tipo_iva, organization_id,
                                 evaluacion_fiscal, origen, cotizacion_concepto_origen_id)
    VALUES (nuevo_id, cv->>'descripcion', (cv->>'cantidad')::numeric, (cv->>'precio_unitario')::numeric,
            (cv->>'moneda')::moneda, (cv->>'total')::numeric,
            COALESCE((cv->>'aplica_iva')::boolean, false),
            COALESCE((cv->>'tasa_iva_aplicada')::numeric, 0.16),
            NULLIF(cv->>'tipo_iva', ''),
            v_org_id, v_aprobada->'evaluacion_fiscal',
            CASE WHEN v_aprobada IS NOT NULL THEN 'cotizacion' ELSE 'manual' END,
            v_aprobada->>'id');
  END LOOP;
  FOR cc IN SELECT * FROM jsonb_array_elements(p_conceptos_costo) LOOP
    INSERT INTO conceptos_costo (embarque_id, concepto, proveedor_nombre, proveedor_id, moneda, monto, organization_id)
    VALUES (nuevo_id, cc->>'concepto', COALESCE(cc->>'proveedor_nombre',''),
      CASE WHEN cc->>'proveedor_id' IS NOT NULL AND cc->>'proveedor_id' <> '' THEN (cc->>'proveedor_id')::uuid END,
      (cc->>'moneda')::moneda, (cc->>'monto')::numeric, v_org_id);
  END LOOP;
  FOR doc IN SELECT * FROM jsonb_array_elements(p_documentos) LOOP
    INSERT INTO documentos_embarque (embarque_id, nombre, archivo, estado, organization_id)
    VALUES (nuevo_id, doc->>'nombre', NULLIF(doc->>'archivo',''),
      CASE WHEN NULLIF(doc->>'archivo','') IS NOT NULL THEN 'Recibido'::estado_documento ELSE 'Pendiente'::estado_documento END,
      v_org_id);
  END LOOP;
  FOR ct IN SELECT * FROM jsonb_array_elements(COALESCE(p_contenedores, '[]'::jsonb)) LOOP
    INSERT INTO embarque_contenedores (
      embarque_id, numero_contenedor, tipo_contenedor, bl_house,
      peso_kg, volumen_m3, piezas, orden, organization_id
    ) VALUES (
      nuevo_id,
      COALESCE(ct->>'numero_contenedor',''),
      COALESCE(ct->>'tipo_contenedor',''),
      NULLIF(ct->>'bl_house',''),
      COALESCE(NULLIF(ct->>'peso_kg','')::numeric, 0),
      COALESCE(NULLIF(ct->>'volumen_m3','')::numeric, 0),
      COALESCE(NULLIF(ct->>'piezas','')::int, 0),
      COALESCE(NULLIF(ct->>'orden','')::int, 1),
      v_org_id
    );
  END LOOP;
  INSERT INTO notas_embarque (embarque_id, contenido, tipo, organization_id)
  VALUES (nuevo_id, 'Embarque creado', 'sistema', v_org_id);
  v_resp := jsonb_build_object('id', nuevo_id);
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.actualizar_embarque_completo(p_embarque_id uuid, p_embarque jsonb, p_conceptos_venta jsonb DEFAULT '[]'::jsonb, p_conceptos_costo jsonb DEFAULT '[]'::jsonb, p_request_id uuid DEFAULT NULL::uuid, p_expected_updated_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE
  v_org_id uuid;
  v_resp jsonb;
  cv jsonb;
  cc jsonb;
  v_incoming_venta_ids uuid[];
  v_incoming_costo_ids uuid[];
  v_new_id uuid;
  v_current_updated_at timestamptz;
  v_embarque_actual public.embarques;
  v_cliente_nuevo uuid;
  v_plan_fiscal jsonb;
  v_confirmacion_fiscal jsonb := p_embarque->'revision_fiscal';
  v_revision_id uuid;
  v_lineas_guardadas jsonb;
  v_lineas_confirmadas jsonb;
  v_importes_antes jsonb;
  v_importes_despues jsonb;
  v_tc_usd numeric;
  v_tc_eur numeric;
BEGIN
  SELECT * INTO v_embarque_actual
    FROM embarques
   WHERE id = p_embarque_id
   FOR UPDATE;
  v_org_id := v_embarque_actual.organization_id;
  v_current_updated_at := v_embarque_actual.updated_at;
  v_cliente_nuevo := COALESCE(NULLIF(p_embarque->>'cliente_id','')::uuid, v_embarque_actual.cliente_id);
  IF v_org_id IS NULL THEN RAISE EXCEPTION 'Embarque no encontrado'; END IF;
  PERFORM public._assert_writer(v_org_id);
  v_resp := public.idempotency_claim(p_request_id, 'actualizar_embarque_completo');
  IF v_resp IS NOT NULL THEN
    IF v_resp->>'embarque_id' IS DISTINCT FROM p_embarque_id::text THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    RETURN v_resp;
  END IF;
  IF p_expected_updated_at IS NOT NULL
     AND v_current_updated_at IS DISTINCT FROM p_expected_updated_at THEN
    RAISE EXCEPTION 'LC_CONFLICTO_CONCURRENCIA: otro usuario modificó este embarque. Recarga y vuelve a intentar.'
      USING ERRCODE = '40001',
            HINT = json_build_object(
              'server_updated_at', v_current_updated_at,
              'client_expected_updated_at', p_expected_updated_at
            )::text;
  END IF;
  PERFORM public._assert_relaciones_embarque(
    v_org_id,
    v_cliente_nuevo,
    NULLIF(p_embarque->>'cotizacion_id','')::uuid,
    p_conceptos_costo
  );
  IF v_embarque_actual.estado NOT IN ('Borrador', 'Cotización') THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_antes
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
  END IF;
  v_plan_fiscal := public._isr_plan_revision_embarque(p_embarque_id, v_cliente_nuevo, p_conceptos_venta);
  IF v_plan_fiscal IS NOT NULL OR v_confirmacion_fiscal IS NOT NULL THEN
    IF v_org_id IS DISTINCT FROM public.org_scope() OR NOT public.has_any_role_in_org_exact(auth.uid(),
      ARRAY['admin','admin_org','contador']::public.app_role[], v_org_id) THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_SIN_PERMISO' USING ERRCODE = '42501';
    END IF;
    IF v_plan_fiscal IS NULL OR v_embarque_actual.deleted_at IS NOT NULL OR p_expected_updated_at IS NULL
      OR v_confirmacion_fiscal->>'huella' IS DISTINCT FROM v_plan_fiscal->>'huella'
      OR length(btrim(COALESCE(v_confirmacion_fiscal->>'motivo', ''))) NOT BETWEEN 10 AND 500 THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.embarque_revisiones_fiscales (organization_id, embarque_id, actor_id, transaccion,
      motivo, snapshot_anterior, snapshot_nuevo, conceptos_anteriores)
    VALUES (v_org_id, p_embarque_id, auth.uid(), txid_current(), btrim(v_confirmacion_fiscal->>'motivo'),
      v_plan_fiscal->'antes', v_plan_fiscal->'despues', v_plan_fiscal->'conceptos_anteriores')
    RETURNING id INTO v_revision_id;
  END IF;
  IF NULLIF(p_embarque->>'tarifa_id', '') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = (p_embarque->>'tarifa_id')::uuid AND t.organization_id = v_org_id
  ) THEN
    RAISE EXCEPTION 'LC_EMBARQUE_TARIFA_INVALIDA: la tarifa no pertenece a tu organización'
      USING ERRCODE = 'P0001';
  END IF;
  UPDATE embarques SET
    cliente_id = COALESCE((p_embarque->>'cliente_id')::uuid, cliente_id),
    cliente_nombre = COALESCE(p_embarque->>'cliente_nombre', cliente_nombre),
    modo = COALESCE((p_embarque->>'modo')::modo_transporte, modo),
    tipo = COALESCE((p_embarque->>'tipo')::tipo_operacion, tipo),
    incoterm = COALESCE((p_embarque->>'incoterm')::incoterm, incoterm),
    bl_master = CASE WHEN p_embarque ? 'bl_master' THEN p_embarque->>'bl_master' ELSE bl_master END,
    bl_house = CASE WHEN p_embarque ? 'bl_house' THEN p_embarque->>'bl_house' ELSE bl_house END,
    agente_aduanal_id = CASE WHEN p_embarque ? 'agente_aduanal_id' THEN NULLIF(p_embarque->>'agente_aduanal_id','')::uuid ELSE agente_aduanal_id END,
    buque = CASE WHEN p_embarque ? 'buque' THEN NULLIF(btrim(p_embarque->>'buque'),'') ELSE buque END,
    viaje = CASE WHEN p_embarque ? 'viaje' THEN NULLIF(btrim(p_embarque->>'viaje'),'') ELSE viaje END,
    naviera = CASE WHEN p_embarque ? 'naviera' THEN p_embarque->>'naviera' ELSE naviera END,
    naviera_id = CASE WHEN p_embarque ? 'naviera_id' THEN NULLIF(p_embarque->>'naviera_id','')::uuid ELSE naviera_id END,
    puerto_origen = CASE WHEN p_embarque ? 'puerto_origen' THEN p_embarque->>'puerto_origen' ELSE puerto_origen END,
    puerto_destino = CASE WHEN p_embarque ? 'puerto_destino' THEN p_embarque->>'puerto_destino' ELSE puerto_destino END,
    aeropuerto_origen = CASE WHEN p_embarque ? 'aeropuerto_origen' THEN p_embarque->>'aeropuerto_origen' ELSE aeropuerto_origen END,
    aeropuerto_destino = CASE WHEN p_embarque ? 'aeropuerto_destino' THEN p_embarque->>'aeropuerto_destino' ELSE aeropuerto_destino END,
    ciudad_origen = CASE WHEN p_embarque ? 'ciudad_origen' THEN p_embarque->>'ciudad_origen' ELSE ciudad_origen END,
    ciudad_destino = CASE WHEN p_embarque ? 'ciudad_destino' THEN p_embarque->>'ciudad_destino' ELSE ciudad_destino END,
    aerolinea = CASE WHEN p_embarque ? 'aerolinea' THEN p_embarque->>'aerolinea' ELSE aerolinea END,
    transportista = CASE WHEN p_embarque ? 'transportista' THEN p_embarque->>'transportista' ELSE transportista END,
    agente = CASE WHEN p_embarque ? 'agente' THEN p_embarque->>'agente' ELSE agente END,
    agente_id = CASE WHEN p_embarque ? 'agente_id' THEN NULLIF(p_embarque->>'agente_id','')::uuid ELSE agente_id END,
    shipper = COALESCE(p_embarque->>'shipper', shipper),
    consignatario = COALESCE(p_embarque->>'consignatario', consignatario),
    descripcion_mercancia = COALESCE(p_embarque->>'descripcion_mercancia', descripcion_mercancia),
    tipo_carga = COALESCE(p_embarque->>'tipo_carga', tipo_carga),
    tipo_servicio = CASE WHEN p_embarque ? 'tipo_servicio' THEN (p_embarque->>'tipo_servicio')::tipo_servicio_maritimo ELSE tipo_servicio END,
    operador = COALESCE(p_embarque->>'operador', operador),
    contenedor = CASE WHEN p_embarque ? 'contenedor' THEN p_embarque->>'contenedor' ELSE contenedor END,
    tipo_contenedor = CASE WHEN p_embarque ? 'tipo_contenedor' THEN p_embarque->>'tipo_contenedor' ELSE tipo_contenedor END,
    peso_kg = COALESCE((p_embarque->>'peso_kg')::numeric, peso_kg),
    volumen_m3 = COALESCE((p_embarque->>'volumen_m3')::numeric, volumen_m3),
    piezas = COALESCE((p_embarque->>'piezas')::int, piezas),
    mawb = CASE WHEN p_embarque ? 'mawb' THEN p_embarque->>'mawb' ELSE mawb END,
    hawb = CASE WHEN p_embarque ? 'hawb' THEN p_embarque->>'hawb' ELSE hawb END,
    carta_porte = CASE WHEN p_embarque ? 'carta_porte' THEN p_embarque->>'carta_porte' ELSE carta_porte END,
    etd = CASE WHEN p_embarque ? 'etd' THEN (p_embarque->>'etd')::date ELSE etd END,
    eta = CASE WHEN p_embarque ? 'eta' THEN (p_embarque->>'eta')::date ELSE eta END,
    tipo_cambio_usd = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_usd','')::numeric, 0), tipo_cambio_usd),
    tipo_cambio_eur = COALESCE(NULLIF(NULLIF(p_embarque->>'tipo_cambio_eur','')::numeric, 0), tipo_cambio_eur),
    msds_archivo = CASE WHEN p_embarque ? 'msds_archivo' THEN p_embarque->>'msds_archivo' ELSE msds_archivo END,
    tarifa_id = CASE WHEN p_embarque ? 'tarifa_id' THEN NULLIF(p_embarque->>'tarifa_id', '')::uuid ELSE tarifa_id END,
    carta_garantia = CASE WHEN p_embarque ? 'carta_garantia' THEN COALESCE((p_embarque->>'carta_garantia')::boolean, false) ELSE carta_garantia END,
    dias_libres_destino = CASE WHEN p_embarque ? 'dias_libres_destino' THEN COALESCE((p_embarque->>'dias_libres_destino')::integer, 0) ELSE dias_libres_destino END,
    dias_almacenaje = CASE WHEN p_embarque ? 'dias_almacenaje' THEN COALESCE((p_embarque->>'dias_almacenaje')::integer, 0) ELSE dias_almacenaje END,
    seguro = CASE WHEN p_embarque ? 'seguro' THEN COALESCE((p_embarque->>'seguro')::boolean, false) ELSE seguro END,
    valor_seguro_usd = CASE WHEN p_embarque ? 'valor_seguro_usd' THEN NULLIF(p_embarque->>'valor_seguro_usd', '')::numeric ELSE valor_seguro_usd END,
    notas = CASE WHEN p_embarque ? 'notas' THEN NULLIF(p_embarque->>'notas', '') ELSE notas END,
    updated_at = now()
  WHERE id = p_embarque_id;
  v_incoming_venta_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_venta) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cv IN SELECT * FROM jsonb_array_elements(p_conceptos_venta) LOOP
    IF COALESCE((cv->>'tasa_ret_iva')::numeric, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_ISR_RETENCION_NO_SOPORTADA' USING ERRCODE = '22023';
    END IF;
    IF cv ? 'id' AND cv->>'id' IS NOT NULL AND cv->>'id' <> '' THEN
      IF cv ? 'cotizacion_concepto_origen_id' AND EXISTS (
        SELECT 1 FROM public.conceptos_venta c
         WHERE c.id = (cv->>'id')::uuid AND c.embarque_id = p_embarque_id
           AND c.cotizacion_concepto_origen_id IS DISTINCT FROM cv->>'cotizacion_concepto_origen_id'
      ) THEN
        RAISE EXCEPTION 'LC_ISR_LINAJE_INVALIDO' USING ERRCODE = '23514';
      END IF;
      -- El trigger conserva el vínculo y calcula el ISR con los datos vigentes.
      UPDATE conceptos_venta SET
        descripcion = COALESCE(cv->>'descripcion', descripcion),
        cantidad = COALESCE((cv->>'cantidad')::numeric, cantidad),
        precio_unitario = COALESCE((cv->>'precio_unitario')::numeric, precio_unitario),
        moneda = COALESCE((cv->>'moneda')::moneda, moneda),
        total = COALESCE((cv->>'total')::numeric, total),
        aplica_iva = COALESCE((cv->>'aplica_iva')::boolean, aplica_iva),
        -- C22 (v13.823.380): una línea exenta jamás conserva tasa > 0, ni
        -- cuando el payload omite la tasa ni cuando arrastra una legacy (0.16).
        -- La columna es NOT NULL, así que la convención es 0, no NULL.
        -- C28 (v13.823.381): reactivar el IVA de una línea antes exenta dejaba
        -- tasa 0 (línea gravada sin IVA). Orden: tasa positiva enviada →
        -- tasa positiva previa → fallback canónico 0.16.
        tasa_iva_aplicada = CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, aplica_iva) = false THEN 0
          ELSE COALESCE(
            NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0),
            NULLIF(tasa_iva_aplicada, 0),
            0.16)
        END,
        tipo_iva = CASE
          WHEN cv ? 'tipo_iva' THEN NULLIF(cv->>'tipo_iva', '')
          ELSE tipo_iva
        END
      WHERE id = (cv->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND deleted_at IS NULL
        AND estado_facturacion IN ('pendiente', 'en_proforma');
    ELSE
      INSERT INTO conceptos_venta (
        embarque_id, descripcion, cantidad, precio_unitario, moneda, total, contenedor_id,
        aplica_iva, tasa_iva_aplicada, tipo_iva, organization_id
      ) VALUES (
        p_embarque_id,
        cv->>'descripcion',
        COALESCE((cv->>'cantidad')::numeric, 1),
        COALESCE((cv->>'precio_unitario')::numeric, 0),
        COALESCE((cv->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cv->>'total')::numeric, 0),
        NULLIF(cv->>'contenedor_id','')::uuid,
        COALESCE((cv->>'aplica_iva')::boolean, false),
        -- C22: alta coherente — exento => 0; gravado => tasa explícita o el
        -- fallback canónico vigente (0.16).
        CASE
          WHEN COALESCE((cv->>'aplica_iva')::boolean, false) = false THEN 0
          ELSE COALESCE(NULLIF((cv->>'tasa_iva_aplicada')::numeric, 0), 0.16)
        END,
        NULLIF(cv->>'tipo_iva', ''),
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_venta_ids := array_append(v_incoming_venta_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_venta
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND estado_facturacion = 'pendiente'
     AND NOT (id = ANY(v_incoming_venta_ids));
  IF v_revision_id IS NOT NULL THEN
    -- Reconcile the approved fiscal inputs with the exact data saved by the normal writer.
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_guardadas
    FROM (SELECT public._isr_base_revision_venta(to_jsonb(c)) ||
        jsonb_build_object('evaluacion_fiscal', c.evaluacion_fiscal) datos
      FROM public.conceptos_venta c WHERE c.embarque_id = p_embarque_id AND c.deleted_at IS NULL) guardadas;
    SELECT COALESCE(jsonb_agg(datos ORDER BY datos), '[]') INTO v_lineas_confirmadas
    FROM (SELECT public._isr_base_revision_venta(l) || jsonb_build_object('evaluacion_fiscal', l->'evaluacion_fiscal') datos
      FROM jsonb_array_elements(v_plan_fiscal->'conceptos_nuevos') l) confirmadas;
    IF v_lineas_guardadas IS DISTINCT FROM v_lineas_confirmadas THEN
      RAISE EXCEPTION 'LC_ISR_REVISION_REQUERIDA' USING ERRCODE = '23514';
    END IF;
    UPDATE public.embarque_revisiones_fiscales SET aplicada_at = clock_timestamp() WHERE id = v_revision_id;
  END IF;
  v_incoming_costo_ids := ARRAY(
    SELECT (elem->>'id')::uuid
      FROM jsonb_array_elements(p_conceptos_costo) elem
     WHERE elem ? 'id' AND elem->>'id' IS NOT NULL AND elem->>'id' <> ''
  );
  FOR cc IN SELECT * FROM jsonb_array_elements(p_conceptos_costo) LOOP
    IF cc ? 'id' AND cc->>'id' IS NOT NULL AND cc->>'id' <> '' THEN
      UPDATE conceptos_costo SET
        concepto = COALESCE(cc->>'concepto', concepto),
        proveedor_nombre = CASE
          WHEN cc ? 'proveedor_nombre' AND COALESCE(btrim(cc->>'proveedor_nombre'), '') <> ''
            THEN cc->>'proveedor_nombre'
          ELSE proveedor_nombre
        END,
        proveedor_id = CASE
          WHEN cc ? 'proveedor_id' AND cc->>'proveedor_id' IS NOT NULL AND cc->>'proveedor_id' <> ''
            THEN (cc->>'proveedor_id')::uuid
          ELSE proveedor_id
        END,
        moneda = COALESCE((cc->>'moneda')::moneda, moneda),
        monto = COALESCE((cc->>'monto')::numeric, monto)
      WHERE id = (cc->>'id')::uuid
        AND embarque_id = p_embarque_id
        AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado';
    ELSE
      INSERT INTO conceptos_costo (
        embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, contenedor_id, organization_id
      ) VALUES (
        p_embarque_id,
        cc->>'concepto',
        NULLIF(cc->>'proveedor_id','')::uuid,
        COALESCE(cc->>'proveedor_nombre',''),
        COALESCE((cc->>'moneda')::moneda, 'MXN'::moneda),
        COALESCE((cc->>'monto')::numeric, 0),
        NULLIF(cc->>'contenedor_id','')::uuid,
        v_org_id
      )
      RETURNING id INTO v_new_id;
      v_incoming_costo_ids := array_append(v_incoming_costo_ids, v_new_id);
    END IF;
  END LOOP;
  UPDATE conceptos_costo
     SET deleted_at = now()
   WHERE embarque_id = p_embarque_id
     AND deleted_at IS NULL
     AND COALESCE(estado_liquidacion, 'Pendiente') <> 'Pagado'
     AND NOT EXISTS (
       SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        WHERE pfc.concepto_costo_id = conceptos_costo.id
     )
     AND NOT (id = ANY(v_incoming_costo_ids));
  IF v_importes_antes IS NOT NULL THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_array(lado, moneda, monto) ORDER BY lado, moneda, monto), '[]'::jsonb)
      INTO v_importes_despues
      FROM (
        SELECT 'venta' AS lado, moneda, total AS monto FROM public.conceptos_venta
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
        UNION ALL
        SELECT 'costo', moneda, monto FROM public.conceptos_costo
        WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
      ) importes;
    SELECT tipo_cambio_usd, tipo_cambio_eur INTO v_tc_usd, v_tc_eur FROM public.embarques WHERE id = p_embarque_id;
    IF (v_importes_antes IS DISTINCT FROM v_importes_despues
        OR v_tc_usd IS DISTINCT FROM v_embarque_actual.tipo_cambio_usd
        OR v_tc_eur IS DISTINCT FROM v_embarque_actual.tipo_cambio_eur)
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(v_importes_despues) fila
         WHERE (fila->>1 <> 'USD' AND NOT (COALESCE(v_tc_usd, 0) > 0 AND v_tc_usd < 'Infinity'::numeric))
            OR (fila->>1 = 'EUR' AND NOT (COALESCE(v_tc_eur, 0) > 0 AND v_tc_eur < 'Infinity'::numeric))
       ) THEN
      RAISE EXCEPTION 'LC_MARGEN_TC_REQUERIDO: captura los tipos de cambio para calcular el margen.'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  v_resp := jsonb_build_object('ok', true, 'embarque_id', p_embarque_id);
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp;
END;
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.get_embarque_full(p_embarque_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $$
  SELECT CASE
    -- R221: un embarque en la papelera (deleted_at) NO debe abrirse por deep
    -- link ni por RPC: se responde NULL igual que si no existiera (ELIMP00293).
    WHEN NOT EXISTS (SELECT 1 FROM embarques WHERE id = p_embarque_id AND deleted_at IS NULL) THEN NULL
    ELSE jsonb_build_object(
      'embarque', (
        SELECT to_jsonb(s)
               || COALESCE((
                    SELECT to_jsonb(i) - 'id' - 'organization_id'
                    FROM embarques_interno_v i WHERE i.id = s.id
                  ), '{}'::jsonb)
        FROM (
          SELECT e.id, e.expediente, e.cliente_id, e.cliente_nombre, e.modo, e.tipo,
                 e.shipper, e.consignatario, e.descripcion_mercancia, e.peso_kg,
                 e.volumen_m3, e.piezas, e.incoterm, e.estado, e.operador,
                 e.puerto_origen, e.puerto_destino, e.naviera, e.bl_master, e.bl_house,
                 e.tipo_servicio, e.contenedor, e.tipo_contenedor,
                 e.aeropuerto_origen, e.aeropuerto_destino, e.aerolinea, e.mawb, e.hawb,
                 e.ciudad_origen, e.ciudad_destino, e.transportista, e.carta_porte,
                 e.etd, e.eta, e.fecha_llegada_real, e.fecha_creacion,
                 e.tipo_cambio_usd, e.tipo_cambio_eur, e.created_at, e.updated_at,
                 e.tipo_carga, e.msds_archivo, e.agente, e.cotizacion_id,
                 e.organization_id, e.tiene_proforma, e.etd_original, e.eta_original,
                 e.deleted_at, e.deleted_by, e.created_by, e.vendedora_id, e.tarifa_id,
                 e.carta_garantia, e.dias_libres_destino, e.dias_almacenaje, e.seguro,
                 e.valor_seguro_usd, e.notas, e.cerrado_at, e.cerrado_por,
                 e.reabierto_at, e.reabierto_por, e.tarifa_id_original,
                 e.tarifa_id_aplicada, e.tarifa_decision, e.tarifa_revalidada_en,
                 e.tarifa_revalidada_por, e.facturado_historico,
                 e.cobro_cliente_status, e.cobro_cliente_actualizado_at,
                 e.agente_id, e.naviera_id, e.sin_comision,
                 e.agente_aduanal_id, e.buque, e.viaje
          FROM embarques e WHERE e.id = p_embarque_id AND e.deleted_at IS NULL
        ) s
      ),
      'conceptosVenta', COALESCE((
        SELECT jsonb_agg(to_jsonb(cv.*) ORDER BY cv.created_at, cv.id)
        FROM conceptos_venta cv
        WHERE cv.embarque_id = p_embarque_id
          AND cv.deleted_at IS NULL
      ), '[]'::jsonb),
      'conceptosCosto', COALESCE((
        SELECT jsonb_agg(to_jsonb(cc.*) ORDER BY cc.created_at, cc.id)
        FROM conceptos_costo cc
        WHERE cc.embarque_id = p_embarque_id
          AND cc.deleted_at IS NULL
      ), '[]'::jsonb),
      'documentos', COALESCE((
        SELECT jsonb_agg(to_jsonb(d.*) ORDER BY d.created_at, d.id)
        FROM documentos_embarque d
        WHERE d.embarque_id = p_embarque_id
          AND d.deleted_at IS NULL
      ), '[]'::jsonb),
      'notas', COALESCE((
        SELECT jsonb_agg(to_jsonb(n.*) ORDER BY n.fecha DESC)
        FROM notas_embarque n
        WHERE n.embarque_id = p_embarque_id
          AND n.deleted_at IS NULL
      ), '[]'::jsonb),
      'facturas', COALESCE((
        SELECT jsonb_agg(to_jsonb(f.*) ORDER BY f.created_at, f.id)
        FROM facturas f
        WHERE f.embarque_id = p_embarque_id
          AND f.deleted_at IS NULL
      ), '[]'::jsonb)
    )
  END;
$$;
