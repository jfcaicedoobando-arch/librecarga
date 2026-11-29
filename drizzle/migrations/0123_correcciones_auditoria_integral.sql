-- 1. facturapi_credenciales: permisos de rol por organización (no has_role global) y columnas no secretas
DROP POLICY IF EXISTS "gestionar credenciales facturapi de su org" ON public.facturapi_credenciales;
CREATE POLICY "gestionar credenciales facturapi de su org" ON public.facturapi_credenciales
  FOR ALL TO authenticated
  USING (
    public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact((SELECT auth.uid() AS uid), ARRAY['admin','admin_org','super_admin','contador']::public.app_role[], organization_id)
  )
  WITH CHECK (
    public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact((SELECT auth.uid() AS uid), ARRAY['admin','admin_org','super_admin','contador']::public.app_role[], organization_id)
  );

DROP POLICY IF EXISTS "leer credenciales facturapi de su org" ON public.facturapi_credenciales;
CREATE POLICY "leer credenciales facturapi de su org" ON public.facturapi_credenciales
  FOR SELECT TO authenticated
  USING (
    public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact((SELECT auth.uid() AS uid), ARRAY['admin','admin_org','super_admin','contador']::public.app_role[], organization_id)
  );

REVOKE INSERT, UPDATE ON public.facturapi_credenciales FROM authenticated;
GRANT INSERT (
  organization_id, facturapi_org_id, ambiente,
  datos_fiscales_completos, certificado_cargado, certificado_vence_at
) ON public.facturapi_credenciales TO authenticated;
GRANT UPDATE (
  facturapi_org_id, ambiente, datos_fiscales_completos,
  certificado_cargado, certificado_vence_at, updated_at
) ON public.facturapi_credenciales TO authenticated;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._crm_pricing_hay_tarifa_vigente(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH s AS (
    SELECT sp.*, greatest((now() AT TIME ZONE 'America/Mexico_City')::date,
             coalesce(sp.fecha_tentativa_carga::date, (now() AT TIME ZONE 'America/Mexico_City')::date)) AS f
      FROM public.crm_solicitudes_pricing sp WHERE sp.id = p_id AND sp.deleted_at IS NULL
  )
  SELECT EXISTS (
    SELECT 1 FROM s JOIN public.costeo_tarifas t ON t.organization_id = s.organization_id
     WHERE t.estado = 'vigente' AND t.estado_aprobacion = 'vigente'
       AND t.vigente_desde <= s.f AND t.vigente_hasta >= s.f
       AND (
         (s.servicio = 'Aéreo' AND t.modo = 'Aéreo'
           AND t.aeropuerto_origen = upper(substring(s.pol from '^\s*([A-Za-z]{3})(?:\s|$|—|-)'))
           AND t.aeropuerto_destino = upper(substring(s.pod from '^\s*([A-Za-z]{3})(?:\s|$|—|-)')))
         OR
         (s.servicio = 'Marítimo' AND s.submodalidad = 'FCL' AND coalesce(t.modo, 'Marítimo') = 'Marítimo'
           AND EXISTS (SELECT 1 FROM public.costeo_rutas r
               JOIN public.puertos po ON po.id = r.puerto_origen_id
               JOIN public.puertos pd ON pd.id = r.puerto_destino_id
              WHERE r.id = t.ruta_id
                AND upper(po.code) = upper(substring(s.pol from '\(([A-Za-z0-9]{5})\)\s*$'))
                AND upper(pd.code) = upper(substring(s.pod from '\(([A-Za-z0-9]{5})\)\s*$')))
           AND EXISTS (SELECT 1 FROM public.tipos_contenedor tc WHERE tc.id = t.tipo_contenedor_id
                AND lower(tc.name) = lower(trim(coalesce(nullif(s.tipo_carga, ''), s.container_size)))))
         OR
         (s.servicio = 'Terrestre' AND t.modo = 'Terrestre' AND t.submodalidad = s.submodalidad
           AND ((s.origen_cp IS NOT NULL AND t.origen_cp = s.origen_cp)
                OR lower(trim(t.origen_ciudad)) = lower(trim(s.pol)))
           AND ((s.destino_cp IS NOT NULL AND t.destino_cp = s.destino_cp)
                OR lower(trim(t.destino_ciudad)) = lower(trim(s.pod)))
           AND (s.submodalidad <> 'FTL' OR lower(trim(t.tipo_unidad)) = lower(trim(s.tipo_unidad))))
       )
  )
$function$;

REVOKE ALL ON FUNCTION public._crm_pricing_hay_tarifa_vigente(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._crm_pricing_hay_tarifa_vigente(uuid) TO service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.aplicar_anticipo_a_factura(p_anticipo_id uuid, p_factura_id uuid, p_monto numeric, p_fecha_aplicacion date DEFAULT NULL::date, p_request_id uuid DEFAULT NULL::uuid)
RETURNS public.anticipos_aplicaciones
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  v_ant public.anticipos_proveedor;
  v_fact public.proveedor_facturas;
  v_pago public.pagos_proveedor;
  v_ap public.anticipos_aplicaciones;
  v_uid uuid := auth.uid();
  v_email text;
  v_monto_convertido numeric(18,4);
  v_monto_historico numeric(18,4);
  v_tc_aplicacion numeric;
  v_autorizado boolean;
  v_cached jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MONTO_INVALIDO: El monto a aplicar debe ser mayor a cero.';
  END IF;
  SELECT * INTO v_ant FROM public.anticipos_proveedor WHERE id = p_anticipo_id FOR UPDATE;
  IF v_ant.id IS NULL OR v_ant.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_NO_EXISTE: El anticipo no existe.';
  END IF;
  IF NOT public.rls_tenant_scope_ok(v_ant.organization_id)
     OR v_ant.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ANTICIPO_OTRA_ORG: El anticipo pertenece a otra organización.'
      USING ERRCODE = '42501';
  END IF;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], v_ant.organization_id
  );
  IF NOT v_autorizado THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden aplicar anticipos.'
      USING ERRCODE = '42501';
  END IF;
  v_cached := public.idempotency_claim(p_request_id, 'aplicar_anticipo_a_factura');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_ANTICIPO_EN_PROCESO: Esta aplicación de anticipo ya está en proceso; espera unos segundos y verifica antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    SELECT * INTO v_ap FROM public.anticipos_aplicaciones
     WHERE id = (v_cached->>'aplicacion_id')::uuid
       AND organization_id = v_ant.organization_id;
    IF v_ap.id IS NOT NULL THEN
      RETURN v_ap;
    END IF;
  END IF;
  IF v_ant.estado = 'cancelado' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_CANCELADO: El anticipo está cancelado.';
  END IF;
  IF v_ant.saldo_disponible + 0.01 < p_monto THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_SALDO: Saldo disponible (%.4f) insuficiente para aplicar %.4f.',
      v_ant.saldo_disponible, p_monto;
  END IF;
  p_fecha_aplicacion := COALESCE(p_fecha_aplicacion, public.fecha_negocio_mx());
  SELECT * INTO v_fact FROM public.proveedor_facturas WHERE id = p_factura_id AND deleted_at IS NULL FOR UPDATE;
  IF v_fact.id IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_INVALIDA: La factura no existe.';
  END IF;
  IF v_fact.estado_aprobacion <> 'aprobada' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_INVALIDA: La factura debe estar aprobada antes de aplicar un anticipo.';
  END IF;
  IF v_fact.estado = 'Cancelada'::public.estado_proveedor_factura THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FACTURA_NO_VIVA: La factura está Cancelada y no admite anticipos.'
      USING ERRCODE = '23514';
  END IF;
  IF v_fact.organization_id <> v_ant.organization_id THEN
    RAISE EXCEPTION 'LC_ANTICIPO_ORG_MISMATCH: Anticipo y factura pertenecen a organizaciones distintas.';
  END IF;
  IF v_fact.proveedor_id IS DISTINCT FROM v_ant.proveedor_id THEN
    RAISE EXCEPTION 'LC_ANTICIPO_PROVEEDOR_MISMATCH: Anticipo y factura pertenecen a proveedores distintos.';
  END IF;
  -- Audit135: civil dates must be chronological; downstream payment guards
  -- continue to enforce business date and closed accounting periods.
  IF p_fecha_aplicacion IS NULL
     OR p_fecha_aplicacion < v_ant.fecha_anticipo
     OR p_fecha_aplicacion < v_fact.fecha_emision THEN
    RAISE EXCEPTION 'LC_ANTICIPO_APLICACION_FECHA: La aplicación no puede preceder a la entrega del anticipo ni a la emisión de la factura.'
      USING ERRCODE = '22023';
  END IF;
  IF v_ant.moneda = v_fact.moneda THEN
    v_monto_convertido := p_monto;
    v_monto_historico := p_monto;
  ELSE
    v_monto_convertido := public.convertir_monto_dof(
      p_monto, v_ant.moneda::text, v_fact.moneda::text, p_fecha_aplicacion);
    BEGIN
      v_monto_historico := public.convertir_monto_pago_a_factura(
        p_monto, v_ant.moneda, v_ant.tipo_cambio_usd, v_fact.moneda, v_fact.tipo_cambio_usd);
    EXCEPTION WHEN OTHERS THEN
      v_monto_historico := NULL;
    END;
  END IF;
  v_tc_aplicacion := CASE
    WHEN v_ant.moneda = v_fact.moneda THEN v_ant.tipo_cambio_usd
    WHEN v_ant.moneda = 'MXN'::public.moneda THEN
      COALESCE(public.tc_dof_moneda(p_fecha_aplicacion, v_fact.moneda::text), v_ant.tipo_cambio_usd)
    ELSE COALESCE(public.tc_dof_moneda(p_fecha_aplicacion, v_ant.moneda::text), v_ant.tipo_cambio_usd)
  END;
  INSERT INTO public.pagos_proveedor
    (organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
     tipo_cambio_usd, metodo_pago, referencia, cuenta_bancaria_id, notas,
     created_by, es_anticipo_aplicado)
  VALUES
    (v_ant.organization_id, p_factura_id, p_fecha_aplicacion, p_monto, v_ant.moneda,
     v_tc_aplicacion,
     COALESCE(NULLIF(TRIM(v_ant.metodo_pago), ''), 'Transferencia'),
     COALESCE(v_ant.referencia,'') || ' (anticipo ' || v_ant.id::text || ')',
     v_ant.cuenta_bancaria_id, 'Aplicación de anticipo ' || v_ant.id::text,
     v_uid, true)
  RETURNING * INTO v_pago;
  -- MNY-P2.4: se relee el pago para tomar el valor que dejaron los triggers.
  SELECT * INTO v_pago FROM public.pagos_proveedor WHERE id = v_pago.id;
  INSERT INTO public.anticipos_aplicaciones
    (organization_id, anticipo_id, proveedor_factura_id, pago_proveedor_id,
     monto_aplicado, moneda_aplicada, fecha_aplicacion, created_by)
  VALUES
    (v_ant.organization_id, p_anticipo_id, p_factura_id, v_pago.id,
     p_monto, v_ant.moneda, p_fecha_aplicacion, v_uid)
  RETURNING * INTO v_ap;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_ant.organization_id, v_uid, COALESCE(v_email,''), 'aplicar_anticipo_a_factura', 'cxp',
            v_ap.id, 'Aplicación ' || v_ap.id::text,
            jsonb_build_object('anticipo_id', p_anticipo_id, 'factura_id', p_factura_id,
                               'monto', p_monto, 'moneda', v_ant.moneda,
                               'monto_convertido', COALESCE(v_pago.monto_en_moneda_factura, v_monto_convertido),
                               'tc_aplicacion_dof', v_tc_aplicacion,
                               'monto_tc_historico', v_monto_historico,
                               'diferencial_cambiario',
                                 CASE WHEN v_monto_historico IS NULL THEN NULL
                                      ELSE round(COALESCE(v_pago.monto_en_moneda_factura, v_monto_convertido) - v_monto_historico, 4) END,
                               'pago_id', v_pago.id));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en aplicar_anticipo_a_factura: % %', SQLSTATE, SQLERRM;
  END;
  PERFORM public.idempotency_store(p_request_id,
    jsonb_build_object('aplicacion_id', v_ap.id, 'pago_id', v_pago.id, 'organization_id', v_ant.organization_id));
  RETURN v_ap;
END;
$$;

REVOKE ALL ON FUNCTION public.aplicar_anticipo_a_factura(uuid, uuid, numeric, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.aplicar_anticipo_a_factura(uuid, uuid, numeric, date, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.aplicar_anticipo_a_factura(uuid, uuid, numeric, date, uuid) TO service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.ejecutar_pago_programado(p_factura_id uuid, p_cuenta_bancaria_id uuid, p_fecha date, p_monto numeric, p_metodo_pago text DEFAULT 'Transferencia'::text, p_referencia text DEFAULT ''::text, p_request_id uuid DEFAULT NULL::uuid, p_tipo_cambio numeric DEFAULT NULL::numeric)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_factura public.proveedor_facturas;
  v_cuenta public.cuentas_bancarias;
  v_saldo_cuenta numeric;
  v_pago public.pagos_proveedor;
  v_mov_id uuid;
  v_resp jsonb;
  v_cached jsonb;
  v_efectivo boolean := lower(btrim(COALESCE(p_metodo_pago, ''))) IN ('efectivo', '01');
  v_tc numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  IF p_monto IS NULL OR p_monto <= 0 OR p_monto::text IN ('NaN', 'Infinity', '-Infinity') THEN
    RAISE EXCEPTION 'LC_PAGO_MONTO_INVALIDO: El monto del pago no es válido.';
  END IF;

  SELECT * INTO v_factura
    FROM public.proveedor_facturas
    WHERE id = p_factura_id AND deleted_at IS NULL
    FOR UPDATE;
  IF v_factura.id IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: La factura de proveedor no existe o fue eliminada.';
  END IF;

  v_org := v_factura.organization_id;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','tesorero']::public.app_role[], v_org
  ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: Tu rol no puede ejecutar pagos programados en esta organización.'
      USING ERRCODE = '42501';
  END IF;

  v_cached := public.idempotency_claim(p_request_id, 'ejecutar_pago_programado');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_PAGO_PROGRAMADO_EN_PROCESO: Este pago programado ya está en proceso; espera unos segundos y verifica antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    IF (v_cached ? 'organization_id') AND (v_cached->>'organization_id')::uuid IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la llave de idempotencia pertenece a otra organización.' USING ERRCODE = '42501';
    END IF;
    RETURN v_cached - 'organization_id';
  END IF;

  IF v_factura.fecha_programada_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_SIN_PROGRAMACION: la factura no tiene fecha programada de pago; prográmala antes de ejecutarla.'
      USING ERRCODE = 'P0001';
  END IF;

  IF p_fecha IS NULL
     OR (v_factura.fecha_emision IS NOT NULL AND p_fecha < v_factura.fecha_emision)
     OR p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: la fecha del pago (%) debe estar entre la emisión (%) y hoy (%).',
      p_fecha, v_factura.fecha_emision, public.fecha_negocio_mx() USING ERRCODE = 'P0001';
  END IF;

  -- La valuación del pago es explícita: no se copia silenciosamente del documento.
  IF v_factura.moneda <> 'MXN'::public.moneda AND
     (p_tipo_cambio IS NULL OR p_tipo_cambio <= 0
       OR p_tipo_cambio::text IN ('NaN', 'Infinity', '-Infinity')) THEN
    RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: captura un tipo de cambio MXN por % válido y mayor que cero.', v_factura.moneda;
  END IF;
  v_tc := CASE WHEN v_factura.moneda = 'MXN'::public.moneda THEN NULL ELSE p_tipo_cambio END;

  -- Caja/efectivo no exige ni utiliza banco, incluso si el cliente conservó una cuenta previa.
  IF NOT v_efectivo THEN
    SELECT * INTO v_cuenta
      FROM public.cuentas_bancarias
      WHERE id = p_cuenta_bancaria_id AND deleted_at IS NULL
      FOR UPDATE;
    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_CUENTA_NO_EXISTE: La cuenta bancaria no existe o fue eliminada.';
    END IF;

    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_CUENTA_ORG_MISMATCH: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF NOT COALESCE(v_cuenta.activa, false) THEN
      RAISE EXCEPTION 'LC_CUENTA_INACTIVA: La cuenta bancaria está inactiva.';
    END IF;

    IF v_cuenta.moneda <> v_factura.moneda THEN
      RAISE EXCEPTION 'LC_PAGO_MONEDA_CUENTA_MISMATCH: La moneda de la cuenta (%) no coincide con la de la factura (%).',
        v_cuenta.moneda, v_factura.moneda;
    END IF;

    v_saldo_cuenta := public.saldo_cuenta_bancaria(v_cuenta.id);

    IF p_monto > v_saldo_cuenta + 0.005 THEN
      RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: El saldo de la cuenta (%) es insuficiente para pagar %.',
        round(v_saldo_cuenta, 2), round(p_monto, 2);
    END IF;

  END IF;

  INSERT INTO public.pagos_proveedor (
    organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
    metodo_pago, referencia, cuenta_bancaria_id, notas, created_by, tipo_cambio_usd
  ) VALUES (
    v_org, p_factura_id, p_fecha, p_monto, v_factura.moneda,
    p_metodo_pago, COALESCE(p_referencia, ''), v_cuenta.id,
    'Ejecución de pago programado', v_uid, v_tc
  )
  RETURNING * INTO v_pago;

  IF NOT v_efectivo THEN
    INSERT INTO public.bbva_movimientos (
      organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
      cargo, abono, saldo, hash_dedupe, estado_conciliacion,
      pago_proveedor_id, conciliado_por, conciliado_at, importado_por
    ) VALUES (
      v_org, v_cuenta.id, p_fecha,
      'Pago programado: ' || COALESCE(v_factura.proveedor_nombre, ''),
      COALESCE(p_referencia, ''),
      p_monto, 0, v_saldo_cuenta - p_monto,
      'pago-programado-' || v_pago.id::text,
      'Conciliado', v_pago.id, v_uid, now(), v_uid
    )
    RETURNING id INTO v_mov_id;

  END IF;

  v_resp := jsonb_build_object(
    'pago_id', v_pago.id,
    'movimiento_id', v_mov_id,
    'saldo_cuenta_restante', v_saldo_cuenta - p_monto,
    'organization_id', v_org
  );

  PERFORM public.idempotency_store(p_request_id, v_resp);

  RETURN v_resp - 'organization_id';
END;
$$;

REVOKE ALL ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_pago_proveedor_lote(p_payload jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_proveedor_id uuid := (p_payload->>'proveedor_id')::uuid;
  v_fecha date := COALESCE((p_payload->>'fecha_pago')::date, public.fecha_negocio_mx());
  v_moneda public.moneda := (p_payload->>'moneda')::public.moneda;
  v_tc numeric := NULLIF(p_payload->>'tipo_cambio_usd','')::numeric;
  -- Ola 11 · RNF-05: importe real de la transferencia (nuevo en el payload).
  v_importe numeric := NULLIF(p_payload->>'importe_recibido','')::numeric;
  v_metodo text := COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia');
  v_referencia text := COALESCE(NULLIF(TRIM(p_payload->>'referencia'), ''), '');
  -- MNY P1.2: Efectivo NUNCA genera salida bancaria. Si el cliente manda una
  -- cuenta obsoleta (selector no limpiado al cambiar de método), se ignora de
  -- forma autoritativa para no crear un cargo bancario fantasma.
  v_efectivo boolean := lower(btrim(COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia'))) IN ('efectivo', '01');
  v_cuenta_id uuid := CASE
    WHEN lower(btrim(COALESCE(NULLIF(TRIM(p_payload->>'metodo_pago'), ''), 'Transferencia'))) IN ('efectivo', '01')
      THEN NULL
    ELSE NULLIF(p_payload->>'cuenta_bancaria_id','')::uuid
  END;
  v_notas text := COALESCE(p_payload->>'notas','');

  -- BL-02 · idempotencia (espejo RNF-01 de registrar_pago_cliente_lote):
  -- llave opcional del cliente para deduplicar dobles submits/reintentos.
  v_request_id uuid := NULLIF(p_payload->>'request_id','')::uuid;
  v_cached jsonb;
  v_cuenta public.cuentas_bancarias;
  v_proveedor_nombre text;
  v_total numeric := 0;
  v_lote_id uuid;
  v_renglon jsonb;
  v_fecha_emision date;
  -- Ola 12 · R3BD-03: moneda de la factura para el guard de paridad.
  v_moneda_factura public.moneda;
  -- BL-03: estado de la factura para el guard de vida.
  v_estado_factura public.estado_proveedor_factura;
  v_n int := 0;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  SELECT organization_id, nombre INTO v_org, v_proveedor_nombre
  FROM public.proveedores WHERE id = v_proveedor_id AND deleted_at IS NULL;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_NO_EXISTE: El proveedor no existe.';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_OTRA_ORG: El proveedor pertenece a otra organización.';
  END IF;

  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[],
       v_org) THEN
    RAISE EXCEPTION 'LC_LOTE_SIN_ROL: Sólo administración, contabilidad o tesorería pueden registrar pagos en lote.'
      USING ERRCODE = '42501';
  END IF;

  v_cached := public.idempotency_claim(v_request_id, 'registrar_pago_proveedor_lote');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_LOTE_EN_PROCESO: Este pago en lote ya está en proceso; espera unos segundos y verifica el historial antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    IF (v_cached ? 'organization_id') AND (v_cached->>'organization_id')::uuid IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'LC_LOTE_PROVEEDOR_OTRA_ORG: La llave de idempotencia pertenece a otra organización.' USING ERRCODE = '42501';
    END IF;
    RETURN (v_cached->>'lote_id')::uuid;
  END IF;

  -- Ola 11 · RFE-02/RNF-03: misma regla que el pago individual.
  IF v_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_LOTE_FECHA_FUTURA: La fecha del pago no puede ser futura.'
      USING ERRCODE = '42501';
  END IF;

  -- Ola 12 · R3BD-02 (espejo del guard CxC LC_COBRO_LOTE_TC_REQUERIDO de
  -- RFE-03, 20260821030800:97-100): un lote en USD/EUR sin tipo de cambio NO
  -- se registra. Antes el payload con tipo_cambio_usd NULL pasaba y la
  -- reportería MXN hacía COALESCE(pp.tipo_cambio_usd, 1) → 1:1 silencioso.
  IF v_moneda <> 'MXN'::public.moneda AND (v_tc IS NULL OR v_tc <= 0) THEN
    RAISE EXCEPTION 'LC_LOTE_TC_REQUERIDO: No hay tipo de cambio disponible para un pago en lote en %; reintenta cuando el servicio de tipos de cambio responda.', v_moneda
      USING ERRCODE = '42501';
  END IF;

  IF v_cuenta_id IS NULL AND NOT v_efectivo THEN
    RAISE EXCEPTION 'LC_LOTE_CUENTA_REQUERIDA: Selecciona la cuenta bancaria de donde sale el pago (sólo Efectivo puede omitirla).';
  END IF;

  IF v_cuenta_id IS NOT NULL THEN
    SELECT * INTO v_cuenta FROM public.cuentas_bancarias
    WHERE id = v_cuenta_id AND deleted_at IS NULL FOR UPDATE;

    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_INVALIDA: La cuenta bancaria no existe o está dada de baja.';
    END IF;
    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_OTRA_ORG: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF NOT COALESCE(v_cuenta.activa, false) THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_INACTIVA: La cuenta bancaria está inactiva.';
    END IF;
    IF v_cuenta.moneda <> v_moneda THEN
      RAISE EXCEPTION 'LC_LOTE_CUENTA_DIVISA: La cuenta está en % y el pago en %.', v_cuenta.moneda, v_moneda;
    END IF;
  END IF;

  -- Ola 11 · RNF-06 (espejo RG4-6): una misma factura no puede aparecer dos veces.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    GROUP BY (r->>'factura_id')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'LC_LOTE_FACTURA_DUPLICADA: Hay facturas repetidas en el lote; cada factura sólo puede aparecer una vez.'
      USING ERRCODE = '42501';
  END IF;

  -- Validar renglones y calcular total.
  -- Ola 1 (espejo BL-13 de CxC): los locks se toman en orden determinista por
  -- factura_id, no en el orden del payload; dos lotes concurrentes con las
  -- mismas facturas en orden distinto hacían deadlock.
  FOR v_renglon IN
    SELECT r FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    ORDER BY (r->>'factura_id')::uuid
  LOOP
    IF COALESCE((v_renglon->>'monto')::numeric, 0) <= 0 THEN
      RAISE EXCEPTION 'LC_LOTE_MONTO_INVALIDO: Cada factura del lote debe tener un importe mayor a cero.';
    END IF;

    -- Ola 11 · RFE-02/RNF-03: el SELECT sirve doble — valida que la factura
    -- exista/sea del proveedor y trae fecha_emision para el guard de fecha.
    -- Ola 12 · R3BD-03: también trae la moneda para el guard de paridad.
    -- BL-03: también trae el estado para el guard de vida (paridad CxC).
    -- Ola 1: FOR UPDATE serializa el reparto contra pagos concurrentes.
    SELECT pf.fecha_emision, pf.moneda, pf.estado
      INTO v_fecha_emision, v_moneda_factura, v_estado_factura
    FROM public.proveedor_facturas pf
    WHERE pf.id = (v_renglon->>'factura_id')::uuid
      AND pf.deleted_at IS NULL
      AND pf.organization_id = v_org
      AND pf.proveedor_id = v_proveedor_id
    FOR UPDATE OF pf;

    IF v_fecha_emision IS NULL THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_INVALIDA: Una de las facturas no existe o no pertenece al proveedor seleccionado.';
    END IF;

    -- BL-03: una factura Cancelada no admite pagos (el guard de aprobación
    -- no basta: cancelar_factura_proveedor conservaba estado_aprobacion).
    IF v_estado_factura = 'Cancelada'::public.estado_proveedor_factura THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_NO_VIVA: Una de las facturas del lote está Cancelada y no admite pagos; retírala del reparto.'
        USING ERRCODE = '42501';
    END IF;

    -- Ola 12 · R3BD-03 (paridad CxC): la factura debe ser de la moneda del
    -- lote. Excepción: cruce de monedas permitido sólo con TC válido, porque
    -- el trigger convertir_monto_pago_a_factura convierte con ese TC.
    IF v_moneda_factura <> v_moneda AND (v_tc IS NULL OR v_tc <= 0) THEN
      RAISE EXCEPTION 'LC_LOTE_FACTURA_MONEDA: La factura está en % y el lote en %; captura el tipo de cambio o retira la factura del lote.', v_moneda_factura, v_moneda
        USING ERRCODE = '42501';
    END IF;

    IF v_fecha < v_fecha_emision THEN
      RAISE EXCEPTION 'LC_LOTE_FECHA_PREVIA_EMISION: La fecha del pago es anterior a la emisión de una de las facturas del lote.'
        USING ERRCODE = '42501';
    END IF;

    v_total := v_total + ROUND((v_renglon->>'monto')::numeric, 2);
    v_n := v_n + 1;
  END LOOP;

  IF v_n < 2 THEN
    RAISE EXCEPTION 'LC_LOTE_MINIMO_FACTURAS: Un pago en lote requiere al menos dos facturas.';
  END IF;

  -- Ola 11 · RNF-05 (espejo RG4-5): el reparto debe cuadrar EXACTAMENTE con
  -- la transferencia. Canon RNF-02: comparación exacta tras ROUND a 2
  -- decimales (sin tolerancia), igual que promete el mensaje.
  IF v_importe IS NULL OR v_importe <= 0 THEN
    RAISE EXCEPTION 'LC_LOTE_IMPORTE_REQUERIDO: Captura el importe total de la transferencia.'
      USING ERRCODE = '42501';
  END IF;
  IF ROUND(v_importe, 2) IS DISTINCT FROM ROUND(v_total, 2) THEN
    RAISE EXCEPTION 'LC_LOTE_IMPORTE_NO_CUADRA: El reparto (%) no cuadra con el importe de la transferencia (%); no se permite sobrante sin asignar.', v_total, v_importe
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.pagos_proveedor_lote
    (organization_id, proveedor_id, fecha_pago, moneda, monto_total, tipo_cambio_usd,
     metodo_pago, referencia, cuenta_bancaria_id, notas, created_by)
  VALUES
    (v_org, v_proveedor_id, v_fecha, v_moneda, v_total, v_tc,
     v_metodo, v_referencia, v_cuenta_id, v_notas, v_uid)
  RETURNING id INTO v_lote_id;

  FOR v_renglon IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) LOOP
    INSERT INTO public.pagos_proveedor
      (organization_id, proveedor_factura_id, fecha_pago, monto, moneda, tipo_cambio_usd,
       metodo_pago, referencia, cuenta_bancaria_id, notas, created_by, lote_id)
    VALUES
      (v_org, (v_renglon->>'factura_id')::uuid, v_fecha,
       ROUND((v_renglon->>'monto')::numeric, 2), v_moneda, v_tc,
       v_metodo, v_referencia, v_cuenta_id, v_notas, v_uid, v_lote_id);
  END LOOP;

  IF v_cuenta_id IS NOT NULL THEN
    INSERT INTO public.bbva_movimientos
      (organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
       cargo, abono, hash_dedupe, estado_conciliacion,
       pago_proveedor_lote_id, conciliado_por, conciliado_at, importado_por)
    VALUES
      (v_org, v_cuenta_id, v_fecha,
       'Pago en lote (' || v_n || ' facturas) — ' || COALESCE(v_proveedor_nombre, 'proveedor'),
       v_referencia, v_total, 0, 'lote-' || v_lote_id::text, 'Conciliado',
       v_lote_id, v_uid, now(), v_uid);
  END IF;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_org, v_uid, COALESCE(v_email,''), 'registrar_pago_proveedor_lote', 'cxp',
            v_lote_id, 'Pago en lote ' || v_lote_id::text,
            jsonb_build_object('proveedor_id', v_proveedor_id, 'monto_total', v_total,
                               'importe_recibido', v_importe,
                               'moneda', v_moneda, 'facturas', v_n,
                               'cuenta_bancaria_id', v_cuenta_id, 'referencia', v_referencia));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en registrar_pago_proveedor_lote: % %', SQLSTATE, SQLERRM;
  END;

  -- BL-02: almacena la respuesta para los reintentos con la misma llave
  -- (no-op cuando request_id viene NULL).
  PERFORM public.idempotency_store(v_request_id,
    jsonb_build_object('lote_id', v_lote_id, 'monto_total', v_total, 'facturas', v_n, 'organization_id', v_org));

  RETURN v_lote_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_pago_proveedor_lote(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_proveedor_lote(jsonb) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.convertir_proformas_a_factura(p_proforma_ids uuid[], p_serie_id uuid, p_metodo_pago text, p_forma_pago text, p_uso_cfdi text, p_dias_credito integer DEFAULT NULL::integer, p_notas text DEFAULT NULL::text, p_request_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF facturas
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cached jsonb; v_count int; v_first public.proformas;
  v_org uuid; v_caller_org uuid; v_cliente public.clientes;
  v_serie public.factura_series;
  v_subtotal_usd numeric := 0; v_iva_usd numeric := 0; v_total_usd numeric := 0;
  v_subtotal_mxn numeric := 0; v_iva_mxn numeric := 0; v_total_mxn numeric := 0;
  v_distinct_cli int; v_distinct_org int; v_distinct_tipo int; v_distinct_dias int;
  v_factura_ids uuid[] := ARRAY[]::uuid[];
  v_factura_mxn_id uuid; v_factura_usd_id uuid;
  v_numero_tmp text; v_embarque_ids uuid[];
  v_dias int;
  -- R170-02: fecha de negocio en hora México, no CURRENT_DATE (UTC).
  v_hoy_mx date := (now() AT TIME ZONE 'America/Mexico_City')::date;
BEGIN
  IF p_proforma_ids IS NULL OR array_length(p_proforma_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'Debes proporcionar al menos una proforma';
  END IF;
  IF p_metodo_pago NOT IN ('PUE', 'PPD') THEN
    RAISE EXCEPTION 'Método de pago inválido: %', p_metodo_pago;
  END IF;
  IF coalesce(p_forma_pago, '') = '' OR coalesce(p_uso_cfdi, '') = '' THEN
    RAISE EXCEPTION 'forma_pago y uso_cfdi son obligatorios';
  END IF;

  PERFORM public.convertir_proformas_a_factura_check_embarque_vivo(p_proforma_ids);

  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  v_caller_org := public.org_scope();

  PERFORM 1 FROM public.proformas
    WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL ORDER BY id FOR UPDATE;

  SELECT count(*), count(DISTINCT organization_id), count(DISTINCT cliente_id)
    INTO v_count, v_distinct_org, v_distinct_cli
  FROM public.proformas
  WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL;

  IF v_count <> array_length(p_proforma_ids, 1) THEN
    RAISE EXCEPTION 'Una o más proformas no existen o están eliminadas';
  END IF;
  IF v_distinct_org <> 1 THEN
    RAISE EXCEPTION 'Las proformas deben pertenecer a una sola organización';
  END IF;
  IF v_distinct_cli <> 1 THEN
    RAISE EXCEPTION 'Las proformas deben pertenecer a un solo cliente';
  END IF;

  SELECT * INTO v_first FROM public.proformas
    WHERE id = ANY(p_proforma_ids) ORDER BY created_at ASC LIMIT 1;

  v_org := v_first.organization_id;

  IF NOT public.rls_tenant_scope_ok(v_org) OR v_org IS DISTINCT FROM v_caller_org THEN
    RAISE EXCEPTION 'No puedes convertir proformas de otra organización';
  END IF;

  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['admin','admin_org','super_admin','contador','tesorero','auxiliar_contable','ejecutivo_cobranza']::public.app_role[],
    v_org
  ) THEN
    RAISE EXCEPTION 'LC_PROFORMA_SIN_PERMISO: rol no autorizado para convertir proformas' USING ERRCODE='P0001';
  END IF;

  v_cached := public.idempotency_claim(p_request_id, 'convertir_proformas_a_factura');
  IF v_cached ? 'factura_ids' THEN
    IF v_cached ? 'proforma_ids' AND NOT (
      (v_cached->'proforma_ids') @> to_jsonb(p_proforma_ids) AND to_jsonb(p_proforma_ids) @> (v_cached->'proforma_ids')
    ) THEN
      RAISE EXCEPTION 'LC_ISR_CONVERSION_REVISION' USING ERRCODE='23514';
    END IF;
    RETURN QUERY SELECT f.* FROM public.facturas f
      WHERE f.id = ANY(ARRAY(SELECT jsonb_array_elements_text(v_cached->'factura_ids'))::uuid[])
        AND f.deleted_at IS NULL
        AND f.organization_id = v_org
        AND (f.evaluacion_fiscal IS NULL OR (f.organization_id = public.org_scope()
          AND public.has_any_role_in_org_exact(auth.uid(), ARRAY['admin','admin_org','contador']::public.app_role[],
            f.organization_id)));
    RETURN;
  END IF;

  IF EXISTS (SELECT 1 FROM public.proformas WHERE id = ANY(p_proforma_ids) AND estado_proforma = 'cancelada') THEN
    RAISE EXCEPTION 'LC_PROFORMA_CANCELADA: crea una nueva proforma para refacturar' USING ERRCODE='P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.proformas
    WHERE id = ANY(p_proforma_ids) AND estado_proforma = 'facturada'
  ) THEN
    RAISE EXCEPTION 'LC_PROFORMA_YA_FACTURADA: una o más proformas ya fueron facturadas' USING ERRCODE='P0002';
  END IF;

  -- v13.823.279 — Candado de aceptación: la UI ya oculta la acción para
  -- proformas pendientes o rechazadas, pero la RPC podía llamarse directo y
  -- facturar sin la respuesta del cliente. Para clientes de casa, la RPC
  -- `aceptar_proforma_sin_autorizacion` deja `estado_cliente = 'aceptada'`,
  -- así que ese flujo sigue funcionando igual.
  IF EXISTS (
    SELECT 1 FROM public.proformas
    WHERE id = ANY(p_proforma_ids)
      AND deleted_at IS NULL
      AND coalesce(estado_cliente, 'pendiente') <> 'aceptada'
  ) THEN
    RAISE EXCEPTION 'LC_PROFORMA_REQUIERE_ACEPTACION: una o más proformas no están aceptadas por el cliente (pendiente o rechazada)' USING ERRCODE='P0002';
  END IF;

  -- C25 (v13.823.380) — Una proforma FUENTE ya consolidada repuntó sus
  -- conceptos a la proforma consolidada: facturarla emitiría una factura sin
  -- líneas y la marcaría facturada.
  IF EXISTS (
    SELECT 1 FROM public.proformas
    WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL
      AND estado_revision = 'consolidada'
  ) THEN
    RAISE EXCEPTION 'LC_PROFORMA_FUENTE_CONSOLIDADA: una o más proformas ya fueron consolidadas; factura la proforma consolidada, no sus fuentes' USING ERRCODE='P0002';
  END IF;

  -- C25 — La rama de conceptos (consolidados vs conceptos_venta) se elegía con
  -- `v_first.es_consolidada` para TODO el lote: mezclar tipos podía omitir
  -- líneas y marcar todas las proformas como facturadas.
  SELECT count(DISTINCT es_consolidada) INTO v_distinct_tipo
  FROM public.proformas
  WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL;
  IF COALESCE(v_distinct_tipo, 1) > 1 THEN
    RAISE EXCEPTION 'LC_PROFORMA_MEZCLA_CONSOLIDADA: no puedes fusionar proformas consolidadas con proformas individuales; convierte cada tipo por separado' USING ERRCODE='P0001';
  END IF;

  -- C25 — Condiciones de pago: sin plazo explícito, una fusión con plazos
  -- distintos elegía en silencio el de la proforma más antigua.
  IF array_length(p_proforma_ids, 1) > 1 AND COALESCE(NULLIF(p_dias_credito, 0), NULL) IS NULL THEN
    SELECT count(DISTINCT COALESCE(dias_credito, -1)) INTO v_distinct_dias
    FROM public.proformas
    WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL;
    IF COALESCE(v_distinct_dias, 1) > 1 THEN
      RAISE EXCEPTION 'LC_PROFORMA_DIAS_CREDITO_DISTINTOS: las proformas tienen plazos de crédito distintos; iguala el plazo o indica el plazo de la factura' USING ERRCODE='P0001';
    END IF;
  END IF;



  SELECT * INTO v_cliente FROM public.clientes WHERE id = v_first.cliente_id;
  IF v_cliente IS NULL THEN RAISE EXCEPTION 'Cliente no encontrado'; END IF;

  SELECT * INTO v_serie FROM public.factura_series WHERE id = p_serie_id AND organization_id = v_org;
  IF v_serie IS NULL THEN RAISE EXCEPTION 'Serie no encontrada'; END IF;
  IF NOT COALESCE(v_serie.activa, false) THEN RAISE EXCEPTION 'Serie inactiva'; END IF;

  -- Cascada de plazo de crédito: parámetro → proforma → ficha del cliente → 0.
  v_dias := COALESCE(NULLIF(p_dias_credito, 0), v_first.dias_credito, v_cliente.dias_credito, p_dias_credito, 0);

  IF EXISTS (SELECT 1 FROM public.proformas p WHERE p.id = ANY(p_proforma_ids)
    AND p.organization_id = v_org AND p.evaluacion_fiscal IS NOT NULL) THEN
    IF v_count <> 1 THEN
      RAISE EXCEPTION 'LC_ISR_CONVERSION_REQUIERE_CONSOLIDAR' USING ERRCODE = '23514';
    END IF;
    v_factura_ids := public._isr_convertir_proforma_a_facturas(v_first.id, p_serie_id, p_metodo_pago,
      p_forma_pago, p_uso_cfdi, v_dias, p_notas, v_hoy_mx);
    PERFORM public.idempotency_store(p_request_id, jsonb_build_object('factura_ids', to_jsonb(v_factura_ids),
      'proforma_ids', to_jsonb(p_proforma_ids)));
    RETURN QUERY SELECT f.* FROM public.facturas f WHERE f.id = ANY(v_factura_ids) ORDER BY f.moneda;
    RETURN;
  END IF;

  SELECT array_agg(DISTINCT embarque_id) INTO v_embarque_ids
  FROM public.proformas
  WHERE id = ANY(p_proforma_ids) AND embarque_id IS NOT NULL;

  IF v_first.es_consolidada THEN
    SELECT
      COALESCE(SUM(CASE WHEN moneda = 'MXN'::public.moneda THEN total ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN moneda = 'USD'::public.moneda THEN total ELSE 0 END), 0)
    INTO v_subtotal_mxn, v_subtotal_usd
    FROM public.proforma_conceptos_consolidados
    WHERE proforma_id = ANY(p_proforma_ids) AND deleted_at IS NULL;
  ELSE
    SELECT
      COALESCE(SUM(CASE WHEN moneda = 'MXN'::public.moneda THEN cantidad * precio_unitario ELSE 0 END), 0),
      COALESCE(SUM(CASE WHEN moneda = 'USD'::public.moneda THEN cantidad * precio_unitario ELSE 0 END), 0)
    INTO v_subtotal_mxn, v_subtotal_usd
    FROM public.conceptos_venta
    WHERE proforma_id = ANY(p_proforma_ids) AND deleted_at IS NULL;
  END IF;

  IF v_subtotal_mxn > 0 THEN
    v_numero_tmp := 'BORRADOR-' || substring(replace(gen_random_uuid()::text, '-', '') from 1 for 12);
    INSERT INTO public.facturas (
      numero, embarque_id, expediente, cliente_id, cliente_nombre,
      subtotal, iva, total, moneda, tipo_cambio,
      fecha_emision, fecha_vencimiento, estado,
      organization_id, proforma_id,
      serie_id, folio_fiscal, serie,
      rfc_cliente, uso_cfdi, forma_pago, metodo_pago, dias_credito,
      notas, origen
    ) VALUES (
      v_numero_tmp, v_first.embarque_id, v_first.expediente, v_first.cliente_id, v_first.cliente_nombre,
      0, 0, 0, 'MXN'::public.moneda, 1,
      v_hoy_mx,
      v_hoy_mx + make_interval(days => v_dias),
      'Borrador'::estado_factura, v_org,
      CASE WHEN array_length(p_proforma_ids, 1) = 1 THEN p_proforma_ids[1] ELSE NULL END,
      p_serie_id, NULL, NULL,
      v_cliente.rfc, p_uso_cfdi, p_forma_pago, p_metodo_pago, v_dias,
      p_notas, 'conversion_proforma'
    ) RETURNING id INTO v_factura_mxn_id;

    PERFORM public._convertir_proformas_insertar_conceptos(
      v_factura_mxn_id, p_proforma_ids, v_org, v_first.es_consolidada, 'MXN'::public.moneda
    );

    -- BUG-17: recalcular desde el `total` guardado del renglón (pcc.total en
    -- consolidadas), no desde cantidad*precio_unitario que puede diverger.
    SELECT
      COALESCE(SUM(total), 0),
      COALESCE(SUM(total * COALESCE(tasa_iva_aplicada, 0)), 0)
    INTO v_subtotal_mxn, v_iva_mxn
    FROM public.conceptos_factura
    WHERE factura_id = v_factura_mxn_id AND deleted_at IS NULL;
    v_subtotal_mxn := round(v_subtotal_mxn, 2);
    v_iva_mxn := round(v_iva_mxn, 2);
    v_total_mxn := v_subtotal_mxn + v_iva_mxn;

    UPDATE public.facturas
    SET subtotal = v_subtotal_mxn, iva = v_iva_mxn, total = v_total_mxn
    WHERE id = v_factura_mxn_id;

    IF v_embarque_ids IS NOT NULL THEN
      INSERT INTO public.factura_embarques (factura_id, embarque_id, organization_id)
      SELECT v_factura_mxn_id, unnest(v_embarque_ids), v_org
      ON CONFLICT DO NOTHING;
    END IF;

    v_factura_ids := array_append(v_factura_ids, v_factura_mxn_id);

    INSERT INTO public.bitacora_actividad (
      organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
    ) VALUES (
      v_org, auth.uid(),
      (SELECT email FROM auth.users WHERE id = auth.uid()),
      'factura.borrador_generado', 'facturacion', v_factura_mxn_id, v_numero_tmp,
      jsonb_build_object('proforma_ids', p_proforma_ids, 'serie_id', p_serie_id, 'moneda', 'MXN',
                        'embarque_ids', to_jsonb(v_embarque_ids),
                        'nota', 'Folio interno se asignará al timbrar (FacturAPI)')
    );
  END IF;

  IF v_subtotal_usd > 0 THEN
    v_numero_tmp := 'BORRADOR-' || substring(replace(gen_random_uuid()::text, '-', '') from 1 for 12);
    INSERT INTO public.facturas (
      numero, embarque_id, expediente, cliente_id, cliente_nombre,
      subtotal, iva, total, moneda, tipo_cambio,
      fecha_emision, fecha_vencimiento, estado,
      organization_id, proforma_id,
      serie_id, folio_fiscal, serie,
      rfc_cliente, uso_cfdi, forma_pago, metodo_pago, dias_credito,
      notas, origen
    ) VALUES (
      v_numero_tmp, v_first.embarque_id, v_first.expediente, v_first.cliente_id, v_first.cliente_nombre,
      0, 0, 0, 'USD'::public.moneda, NULL,
      v_hoy_mx,
      v_hoy_mx + make_interval(days => v_dias),
      'Borrador'::estado_factura, v_org,
      CASE WHEN array_length(p_proforma_ids, 1) = 1 THEN p_proforma_ids[1] ELSE NULL END,
      p_serie_id, NULL, NULL,
      v_cliente.rfc, p_uso_cfdi, p_forma_pago, p_metodo_pago, v_dias,
      p_notas, 'conversion_proforma'
    ) RETURNING id INTO v_factura_usd_id;

    PERFORM public._convertir_proformas_insertar_conceptos(
      v_factura_usd_id, p_proforma_ids, v_org, v_first.es_consolidada, 'USD'::public.moneda
    );

    -- BUG-17: recalcular desde el `total` guardado del renglón (pcc.total en
    -- consolidadas), no desde cantidad*precio_unitario que puede diverger.
    SELECT
      COALESCE(SUM(total), 0),
      COALESCE(SUM(total * COALESCE(tasa_iva_aplicada, 0)), 0)
    INTO v_subtotal_usd, v_iva_usd
    FROM public.conceptos_factura
    WHERE factura_id = v_factura_usd_id AND deleted_at IS NULL;
    v_subtotal_usd := round(v_subtotal_usd, 2);
    v_iva_usd := round(v_iva_usd, 2);
    v_total_usd := v_subtotal_usd + v_iva_usd;

    UPDATE public.facturas
    SET subtotal = v_subtotal_usd, iva = v_iva_usd, total = v_total_usd
    WHERE id = v_factura_usd_id;

    IF v_embarque_ids IS NOT NULL THEN
      INSERT INTO public.factura_embarques (factura_id, embarque_id, organization_id)
      SELECT v_factura_usd_id, unnest(v_embarque_ids), v_org
      ON CONFLICT DO NOTHING;
    END IF;

    v_factura_ids := array_append(v_factura_ids, v_factura_usd_id);

    INSERT INTO public.bitacora_actividad (
      organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles
    ) VALUES (
      v_org, auth.uid(),
      (SELECT email FROM auth.users WHERE id = auth.uid()),
      'factura.borrador_generado', 'facturacion', v_factura_usd_id, v_numero_tmp,
      jsonb_build_object('proforma_ids', p_proforma_ids, 'serie_id', p_serie_id, 'moneda', 'USD',
                        'embarque_ids', to_jsonb(v_embarque_ids),
                        'nota', 'Folio interno se asignará al timbrar (FacturAPI)')
    );
  END IF;

  IF array_length(v_factura_ids, 1) > 0 THEN
    -- C30 (v13.823.381): en una fusión de VARIAS proformas las facturas nacen
    -- con `proforma_id = NULL` (una factura, N proformas), así que cada fuente
    -- perdía el enlace al PDF/folio. Se enlaza desde la proforma:
    --   factura_id            → borrador principal (MXN si existe, si no el USD)
    --   factura_secundaria_id → segundo borrador cuando hay MXN + USD
    -- El flujo de una sola proforma no cambia: apunta a la(s) misma(s) factura(s).
    UPDATE public.proformas
    SET estado_proforma = 'facturada',
        fecha_facturacion = v_hoy_mx,
        factura_id = COALESCE(v_factura_mxn_id, v_factura_usd_id),
        factura_secundaria_id = CASE
          WHEN v_factura_mxn_id IS NOT NULL AND v_factura_usd_id IS NOT NULL THEN v_factura_usd_id
          ELSE NULL
        END,
        updated_at = now()
    WHERE id = ANY(p_proforma_ids) AND deleted_at IS NULL;
  END IF;

  IF p_request_id IS NOT NULL THEN
    PERFORM public.idempotency_store(p_request_id, jsonb_build_object('factura_ids', to_jsonb(v_factura_ids), 'proforma_ids', to_jsonb(p_proforma_ids)));
  END IF;

  RETURN QUERY SELECT * FROM public.facturas WHERE id = ANY(v_factura_ids);
END;
$function$;

REVOKE ALL ON FUNCTION public.convertir_proformas_a_factura(uuid[], uuid, text, text, text, integer, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.convertir_proformas_a_factura(uuid[], uuid, text, text, text, integer, text, uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.actualizar_tarifa_con_recargos_rpc(p_id uuid, p_tarifa jsonb, p_recargos jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_org uuid;
  v_es_agente_dueno boolean := false;
  v_recargo jsonb;
  v_id uuid;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_concepto text;
  v_lado text;
  v_monto numeric;
  v_modo_actual text;
  v_moneda_actual text;
  v_moneda_nueva text;
  v_ruta_id uuid;
BEGIN
  SELECT organization_id, modo, moneda
    INTO v_org, v_modo_actual, v_moneda_actual
  FROM public.costeo_tarifas WHERE id = p_id
  FOR UPDATE;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_TARIFA_NO_ENCONTRADA';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    WHERE t.id = p_id
      AND public.has_role(auth.uid(), 'agente_carga'::app_role)
      AND t.agente_id = public.current_agente_id()
      AND t.organization_id = public.current_agente_org()
      AND t.estado_aprobacion = ANY (ARRAY['borrador'::text, 'rechazada'::text])
  ) INTO v_es_agente_dueno;

  IF auth.uid() IS NOT NULL AND NOT v_es_agente_dueno THEN
    IF NOT public.rls_tenant_scope_ok(v_org)
       OR v_org IS DISTINCT FROM public.org_scope()
       OR NOT public.has_any_role_in_org_exact(
         auth.uid(),
         ARRAY['admin','admin_org','gerente_operaciones','ejecutivo_pricing','operador','coordinador_logistico']::public.app_role[],
         v_org
       ) THEN
      RAISE EXCEPTION 'LC_ORG_AJENA';
    END IF;
  END IF;

  v_ruta_id := CASE WHEN p_tarifa ? 'ruta_id' THEN NULLIF(p_tarifa->>'ruta_id', '')::uuid ELSE NULL END;
  IF v_ruta_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.costeo_rutas r WHERE r.id = v_ruta_id AND r.organization_id = v_org
  ) THEN
    RAISE EXCEPTION 'LC_RUTA_AJENA_O_INEXISTENTE';
  END IF;

  v_moneda_nueva := CASE
    WHEN NOT (p_tarifa ? 'moneda') OR NULLIF(btrim(COALESCE(p_tarifa->>'moneda', '')), '') IS NULL
      THEN COALESCE(v_moneda_actual, 'USD')
    ELSE upper(btrim(p_tarifa->>'moneda'))
  END;
  IF COALESCE(v_modo_actual, 'Marítimo') = 'Marítimo' THEN
    v_moneda_nueva := 'USD';
  ELSIF v_moneda_nueva NOT IN ('USD', 'MXN') THEN
    RAISE EXCEPTION 'Moneda no soportada para tarifa %: %', v_modo_actual, v_moneda_nueva USING ERRCODE = '22023';
  END IF;

  IF v_es_agente_dueno THEN
    p_tarifa := jsonb_set(
      COALESCE(p_tarifa, '{}'::jsonb),
      '{agente_id}',
      to_jsonb(public.current_agente_id()::text)
    );
  END IF;

  UPDATE public.costeo_tarifas SET
    agente_id = CASE WHEN p_tarifa ? 'agente_id'
      THEN NULLIF(p_tarifa->>'agente_id', '')::uuid ELSE agente_id END,
    naviera_id = CASE WHEN p_tarifa ? 'naviera_id'
      THEN NULLIF(p_tarifa->>'naviera_id', '')::uuid ELSE naviera_id END,
    ruta_id = CASE WHEN p_tarifa ? 'ruta_id'
      THEN NULLIF(p_tarifa->>'ruta_id', '')::uuid ELSE ruta_id END,
    tipo_contenedor_id = CASE WHEN p_tarifa ? 'tipo_contenedor_id'
      THEN NULLIF(p_tarifa->>'tipo_contenedor_id', '')::uuid ELSE tipo_contenedor_id END,
    flete_base = CASE WHEN p_tarifa ? 'flete_base'
      THEN NULLIF(p_tarifa->>'flete_base', '')::numeric ELSE flete_base END,
    dias_libres_demoras = CASE WHEN p_tarifa ? 'dias_libres_demoras'
      THEN NULLIF(p_tarifa->>'dias_libres_demoras', '')::integer ELSE dias_libres_demoras END,
    vigente_desde = COALESCE(NULLIF(p_tarifa->>'vigente_desde', '')::date, vigente_desde),
    vigente_hasta = COALESCE(NULLIF(p_tarifa->>'vigente_hasta', '')::date, vigente_hasta),
    transit_time_dias = CASE WHEN p_tarifa ? 'transit_time_dias'
      THEN NULLIF(p_tarifa->>'transit_time_dias', '')::integer ELSE transit_time_dias END,
    notas = CASE WHEN p_tarifa ? 'notas'
      THEN NULLIF(p_tarifa->>'notas', '') ELSE notas END,
    moneda = v_moneda_nueva,
    updated_at = now()
  WHERE id = p_id;

  FOR v_recargo IN SELECT value FROM jsonb_array_elements(COALESCE(p_recargos, '[]'::jsonb))
  LOOP
    v_concepto := btrim(COALESCE(v_recargo->>'concepto', ''));
    v_monto := COALESCE(NULLIF(v_recargo->>'monto', '')::numeric, 0);
    IF v_concepto = '' OR v_monto <= 0 THEN CONTINUE; END IF;
    v_lado := COALESCE(NULLIF(v_recargo->>'lado', ''), 'origen');
    v_id := NULLIF(v_recargo->>'id', '')::uuid;

    IF v_id IS NULL THEN
      SELECT r.id INTO v_id
      FROM public.costeo_tarifa_recargos r
      WHERE r.tarifa_id = p_id AND r.organization_id = v_org
        AND r.concepto = v_concepto AND r.lado = v_lado AND r.monto = v_monto
        AND NOT (r.id = ANY(v_ids))
      ORDER BY r.created_at, r.id
      LIMIT 1;
    END IF;

    IF v_id IS NOT NULL THEN
      IF v_id = ANY(v_ids) THEN RAISE EXCEPTION 'LC_RECARGO_DUPLICADO'; END IF;
      UPDATE public.costeo_tarifa_recargos SET
        concepto = v_concepto,
        lado = v_lado,
        monto = v_monto,
        moneda = CASE
          WHEN NOT (v_recargo ? 'ambito') THEN moneda
          WHEN v_recargo->>'ambito' = 'local' THEN 'MXN' ELSE 'USD' END,
        ambito = CASE
          WHEN NOT (v_recargo ? 'ambito') THEN ambito
          WHEN v_recargo->>'ambito' = 'local' THEN 'local' ELSE 'internacional' END,
        aplica_impuesto = CASE WHEN v_recargo ? 'aplica_impuesto' THEN COALESCE((v_recargo->>'aplica_impuesto')::boolean, false) ELSE aplica_impuesto END,
        base = CASE WHEN NOT (v_recargo ? 'base') THEN base
          WHEN v_recargo->>'base' = 'por_embarque' THEN 'por_embarque' ELSE 'por_unidad' END,
        incluido_en_total = COALESCE((v_recargo->>'incluido_en_total')::boolean, true),
        minimo = CASE WHEN NOT (v_recargo ? 'minimo') THEN minimo
          ELSE NULLIF(NULLIF(v_recargo->>'minimo', '')::numeric, 0) END,
        proveedor = CASE WHEN NOT (v_recargo ? 'proveedor') THEN proveedor
          ELSE NULLIF(btrim(COALESCE(v_recargo->>'proveedor', '')), '') END
      WHERE id = v_id AND tarifa_id = p_id AND organization_id = v_org;
      IF NOT FOUND THEN RAISE EXCEPTION 'LC_RECARGO_AJENO_O_INEXISTENTE'; END IF;
    ELSE
      INSERT INTO public.costeo_tarifa_recargos (
        tarifa_id, organization_id, concepto, lado, monto, moneda, base, incluido_en_total, minimo, proveedor, ambito, aplica_impuesto
      ) VALUES (
        p_id, v_org, v_concepto, v_lado, v_monto, (CASE WHEN v_recargo->>'ambito' = 'local' THEN 'MXN' ELSE 'USD' END), CASE WHEN NULLIF(v_recargo->>'base', '') = 'por_embarque' THEN 'por_embarque' ELSE 'por_unidad' END,
        COALESCE((v_recargo->>'incluido_en_total')::boolean, true),
        NULLIF(NULLIF(v_recargo->>'minimo', '')::numeric, 0),
        NULLIF(btrim(COALESCE(v_recargo->>'proveedor', '')), ''),
        (CASE WHEN v_recargo->>'ambito' = 'local' THEN 'local' ELSE 'internacional' END), COALESCE((v_recargo->>'aplica_impuesto')::boolean, false)
      ) RETURNING id INTO v_id;
    END IF;
    v_ids := array_append(v_ids, v_id);
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM public.costeo_tarifa_recargos r
    JOIN public.cotizacion_costos cc ON cc.costeo_tarifa_recargo_id = r.id
      AND cc.organization_id = v_org AND cc.deleted_at IS NULL
    WHERE r.tarifa_id = p_id AND r.organization_id = v_org
      AND NOT (r.id = ANY(v_ids))
  ) THEN
    RAISE EXCEPTION 'LC_RECARGO_COTIZADO_NO_ELIMINABLE';
  END IF;

  DELETE FROM public.costeo_tarifa_recargos
  WHERE tarifa_id = p_id AND organization_id = v_org
    AND NOT (id = ANY(v_ids));
END;
$function$;

REVOKE ALL ON FUNCTION public.actualizar_tarifa_con_recargos_rpc(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_tarifa_con_recargos_rpc(uuid, jsonb, jsonb) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.actualizar_cierre_periodo(
  p_org uuid,
  p_fecha date,
  p_motivo text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid       uuid := auth.uid();
  v_anterior  date;
  v_retroceso boolean;
  v_motivo    text := NULLIF(btrim(COALESCE(p_motivo, '')), '');
BEGIN
  IF p_org IS NULL THEN
    RAISE EXCEPTION 'LC_ORG_REQUERIDA: se requiere la organización' USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.rls_tenant_scope_ok(p_org)
     OR p_org IS DISTINCT FROM public.org_scope()
     OR public.has_any_role_in_org_exact(
       v_uid,
       ARRAY['admin','admin_org','contador','tesorero','super_admin']::public.app_role[],
       p_org
     ) IS NOT TRUE THEN
    RAISE EXCEPTION 'LC_ROL_INSUFICIENTE: necesitas un rol financiero o de administración para cambiar el cierre de periodo'
      USING ERRCODE = '42501';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('cierre-contable:' || p_org::text,0));
  v_anterior := public.cierre_periodo_fecha(p_org);

  -- Retroceso: vaciar el cierre, o mover la fecha hacia atrás (reapertura).
  v_retroceso := v_anterior IS NOT NULL
                 AND (p_fecha IS NULL OR p_fecha < v_anterior);

  IF v_retroceso AND (v_motivo IS NULL OR length(v_motivo) < 10) THEN
    RAISE EXCEPTION 'LC_CIERRE_MOTIVO_REQUERIDO: para reabrir o retroceder el cierre de periodo debes capturar un motivo (mínimo 10 caracteres)'
      USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.configuracion (organization_id, categoria, clave, valor)
  VALUES (p_org, 'contabilidad', 'cierre_periodo_fecha',
          CASE WHEN p_fecha IS NULL THEN 'null'::jsonb ELSE to_jsonb(p_fecha::text) END)
  ON CONFLICT (organization_id, categoria, clave)
  DO UPDATE SET valor = EXCLUDED.valor;

  PERFORM public.registrar_bitacora(
    'configuracion',
    'actualizar_cierre_periodo',
    NULL,
    'contabilidad.cierre_periodo_fecha',
    jsonb_build_object(
      'fecha_anterior', v_anterior,
      'fecha_nueva', p_fecha,
      'retroceso', v_retroceso,
      'motivo', v_motivo
    ),
    p_org,
    v_uid
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.actualizar_cierre_periodo(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.actualizar_cierre_periodo(uuid, date, text) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.conciliar_movimiento_pago(p_mov uuid, p_tipo text, p_pago uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_org uuid;
BEGIN
  IF v_actor IS NULL OR p_tipo IS NULL OR p_tipo NOT IN ('cxp', 'cxc') OR p_pago IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_TRANSICION_INVALIDA: faltan los datos de la conciliación';
  END IF;
  UPDATE public.bbva_movimientos
  SET pago_factura_id = CASE WHEN p_tipo = 'cxc' THEN p_pago END,
      pago_proveedor_id = CASE WHEN p_tipo = 'cxp' THEN p_pago END,
      estado_conciliacion = 'Conciliado',
      conciliado_por = v_actor,
      conciliado_at = now()
  WHERE id = p_mov AND deleted_at IS NULL AND estado_conciliacion = 'Pendiente'
    AND public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND public.has_any_role_in_org_exact(
      v_actor,
      ARRAY['admin','admin_org','super_admin','tesorero','contador','auxiliar_contable']::public.app_role[],
      organization_id
    )
  RETURNING organization_id INTO v_org;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_CONCILIACION_CONCURRENTE';
  END IF;

  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, modulo, accion, entidad_id, detalles
  ) VALUES (
    v_org, v_actor,
    COALESCE((SELECT email FROM auth.users WHERE id = v_actor), ''),
    'tesoreria', 'Concilió movimiento bancario', p_mov,
    jsonb_build_object('tipo', p_tipo, 'pago_id', p_pago)
  );
END;
$fn$;
REVOKE ALL ON FUNCTION public.conciliar_movimiento_pago(uuid,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.conciliar_movimiento_pago(uuid,text,uuid) TO authenticated;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.regenerar_movimiento_pago_proveedor(p_pago_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pago         public.pagos_proveedor;
  v_org          uuid;
BEGIN
  SELECT * INTO v_pago
  FROM public.pagos_proveedor
  WHERE id = p_pago_id AND deleted_at IS NULL
  FOR UPDATE;

  IF v_pago.id IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_PAGO_INEXISTENTE: el pago de proveedor no existe o está eliminado'
      USING ERRCODE = 'P0001';
  END IF;

  -- Ola 6 · RG5-1: fail-closed. Sin organización resuelta no hay forma de
  -- validar la pertenencia del pago: se niega.
  v_org := public.org_scope();
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_SIN_ORG: no hay organización activa para validar el pago; selecciona una organización antes de regenerar el movimiento'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_pago.organization_id)
     OR v_pago.organization_id IS DISTINCT FROM v_org THEN
    RAISE EXCEPTION 'LC_ORG_MISMATCH: el pago pertenece a otra organización'
      USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.has_any_role_in_org_exact(
    auth.uid(),
    ARRAY['tesorero','contador','admin','admin_org','super_admin']::public.app_role[],
    v_pago.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_SIN_PERMISO: se requiere permiso de tesorería para regenerar el movimiento bancario'
      USING ERRCODE = 'P0001';
  END IF;

  -- AUD99/121: rechazar antes de reutilizar históricos o generar efectivo.
  IF v_pago.es_ajuste THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un ajuste no monetario no puede generar ni reutilizar un movimiento bancario'
      USING ERRCODE = 'P0001';
  END IF;

  -- Auditoría 23: el helper reconoce el origen del anticipo antes de crear
  -- nada. El lock del pago serializa reintentos y comparte la ruta idempotente
  -- con el registro/edición normal. Efectivo aplicado válido devuelve NULL.
  IF v_pago.es_anticipo_aplicado
     OR EXISTS (SELECT 1 FROM public.anticipos_aplicaciones aa
                WHERE aa.pago_proveedor_id = p_pago_id AND aa.deleted_at IS NULL) THEN
    RETURN public._movimiento_original_anticipo_aplicado(p_pago_id);
  END IF;
  IF v_pago.lote_id IS NOT NULL THEN
    RETURN public._asegurar_movimiento_pago_proveedor(p_pago_id);
  END IF;
  IF lower(btrim(v_pago.metodo_pago)) IN ('efectivo','01') THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_EFECTIVO: un pago en efectivo no genera cargo bancario'
      USING ERRCODE = '23514';
  END IF;
  IF v_pago.cuenta_bancaria_id IS NULL THEN
    RAISE EXCEPTION 'LC_MOVIMIENTO_SIN_CUENTA: el pago no tiene cuenta bancaria, no hay movimiento que generar'
      USING ERRCODE = 'P0001';
  END IF;
  RETURN public._asegurar_movimiento_pago_proveedor(p_pago_id);
END;
$$;

REVOKE ALL ON FUNCTION public.regenerar_movimiento_pago_proveedor(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.regenerar_movimiento_pago_proveedor(uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.regenerar_movimiento_pago_proveedor(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.regenerar_movimiento_pago_proveedor(uuid) TO service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.devolver_anticipo_proveedor(p_id uuid, p_monto numeric, p_fecha date, p_cuenta_bancaria_id uuid, p_referencia text DEFAULT NULL::text, p_motivo text DEFAULT NULL::text, p_medio text DEFAULT 'Bancario'::text) RETURNS public.anticipos_proveedor
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_row public.anticipos_proveedor;
  v_uid uuid := auth.uid();
  v_email text;
  v_autorizado boolean;
  v_cuenta_org uuid;
  v_hoy_mx date := public.fecha_negocio_mx();
  v_cierre date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  IF COALESCE(trim(p_motivo),'') = '' OR length(trim(p_motivo)) < 3 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MOTIVO_REQUERIDO: Debes indicar el motivo de la devolución.';
  END IF;
  SELECT * INTO v_row FROM public.anticipos_proveedor
   WHERE id = p_id AND deleted_at IS NULL
   FOR UPDATE;
  IF v_row.id IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_NO_EXISTE: El anticipo no existe.';
  END IF;
  IF NOT public.rls_tenant_scope_ok(v_row.organization_id)
     OR v_row.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ANTICIPO_OTRA_ORG: El anticipo pertenece a otra organización.'
      USING ERRCODE = '42501';
  END IF;
  v_autorizado := public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], v_row.organization_id
  );
  IF NOT v_autorizado THEN
    RAISE EXCEPTION 'LC_ANTICIPO_SIN_ROL: Sólo administradores, contabilidad o tesorería pueden registrar devoluciones de anticipo.'
      USING ERRCODE = '42501';
  END IF;
  IF v_row.estado = 'cancelado' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_CANCELADO: El anticipo está cancelado; no puede devolverse.';
  END IF;
  IF v_row.estado = 'devuelto' THEN
    RAISE EXCEPTION 'LC_ANTICIPO_YA_DEVUELTO: Este anticipo ya tiene una devolución registrada.';
  END IF;
  IF p_monto IS NULL OR p_monto <= 0 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MONTO_INVALIDO: El monto devuelto debe ser mayor a cero.';
  END IF;
  IF p_monto > COALESCE(v_row.saldo_disponible,0) + 0.01 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MONTO_EXCEDE_SALDO: La devolución (%) excede el saldo disponible (%).',
      p_monto, COALESCE(v_row.saldo_disponible,0);
  END IF;
  -- F2 (decisión 2026-08-29): sólo devolución TOTAL. Una parcial dejaba el
  -- remanente fuera del sistema (saldo forzado a 0 sin asiento contable).
  IF p_monto < COALESCE(v_row.saldo_disponible,0) - 0.01 THEN
    RAISE EXCEPTION 'LC_ANTICIPO_DEVOLUCION_TOTAL: La devolución debe ser por el saldo completo (%); no se permiten devoluciones parciales.',
      COALESCE(v_row.saldo_disponible,0);
  END IF;
  IF p_fecha IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FECHA_REQUERIDA: Indica la fecha de la devolución.';
  END IF;
  IF p_fecha < v_row.fecha_anticipo THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FECHA_INVALIDA: La devolución no puede ser anterior a la fecha del anticipo (%).',
      v_row.fecha_anticipo;
  END IF;
  -- MNY P1.2: fecha de negocio México, nunca futura, y periodo contable abierto.
  IF p_fecha > v_hoy_mx THEN
    RAISE EXCEPTION 'LC_ANTICIPO_FECHA_FUTURA: la fecha de la devolución (%) no puede ser futura', p_fecha
      USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cierre-contable:' || v_row.organization_id::text, 0));
  IF current_setting('app.bypass_cierre_periodo', true) IS DISTINCT FROM '1' THEN
    v_cierre := public.cierre_periodo_fecha(v_row.organization_id);
    IF v_cierre IS NOT NULL AND p_fecha <= v_cierre THEN
      RAISE EXCEPTION 'LC_PERIODO_CERRADO: el periodo contable está cerrado hasta el %; la fecha % no es válida',
        v_cierre, p_fecha USING ERRCODE = 'P0001';
    END IF;
  END IF;
  IF p_medio IS NULL OR p_medio NOT IN ('Efectivo', 'Bancario') THEN
    RAISE EXCEPTION 'LC_ANTICIPO_MEDIO_DEVOLUCION: Selecciona Efectivo o Bancario.' USING ERRCODE = '22023';
  END IF;
  IF p_medio = 'Efectivo' AND p_cuenta_bancaria_id IS NOT NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_EFECTIVO_CON_CUENTA: Una devolución en efectivo no lleva cuenta bancaria.' USING ERRCODE = '22023';
  END IF;
  IF p_medio = 'Bancario' THEN
  SELECT cb.organization_id INTO v_cuenta_org
    FROM public.cuentas_bancarias cb
   WHERE cb.id = p_cuenta_bancaria_id AND cb.activa AND cb.deleted_at IS NULL
     AND cb.moneda = v_row.moneda
   FOR UPDATE;
  IF v_cuenta_org IS NULL THEN
    RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_REQUERIDA: Selecciona la cuenta bancaria donde entró el dinero.';
  END IF;
  IF v_cuenta_org IS DISTINCT FROM v_row.organization_id THEN
    RAISE EXCEPTION 'LC_ANTICIPO_CUENTA_OTRA_ORG: La cuenta bancaria pertenece a otra organización.'
      USING ERRCODE = '42501';
  END IF;
  END IF;
  UPDATE public.anticipos_proveedor
    SET estado = 'devuelto',
        saldo_disponible = 0,
        monto_devuelto = p_monto,
        fecha_devolucion = p_fecha,
        medio_devolucion = p_medio,
        referencia_devolucion = NULLIF(trim(COALESCE(p_referencia,'')),''),
        motivo_devolucion = trim(p_motivo),
        devuelto_at = now(),
        devuelto_by = v_uid,
        updated_at = now()
    WHERE id = p_id
    RETURNING * INTO v_row;
  -- F1: hash_dedupe es NOT NULL; sin él el INSERT lanzaba 23502 y toda la
  -- devolución hacía rollback.
  IF p_medio = 'Bancario' THEN
  INSERT INTO public.bbva_movimientos
    (organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
     cargo, abono, estado_conciliacion, anticipo_proveedor_id, importado_por, importado_en,
     hash_dedupe)
  VALUES
    (v_row.organization_id, p_cuenta_bancaria_id, p_fecha,
     'Devolución de anticipo ' || v_row.id::text, NULLIF(trim(COALESCE(p_referencia,'')),''),
     0, p_monto, 'Pendiente'::public.estado_conciliacion, v_row.id, v_uid, now(),
     'devolucion-' || v_row.id::text);
  END IF;
  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''), 'devolver_anticipo_proveedor', 'cxp',
            v_row.id, 'Anticipo ' || v_row.id::text,
            jsonb_build_object('motivo', trim(p_motivo), 'monto_devuelto', p_monto,
                               'moneda', v_row.moneda, 'fecha', p_fecha, 'medio', p_medio,
                               'cuenta_bancaria_id', p_cuenta_bancaria_id,
                               'referencia', p_referencia));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en devolver_anticipo_proveedor: % %', SQLSTATE, SQLERRM;
  END;
  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public.devolver_anticipo_proveedor(uuid, numeric, date, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.devolver_anticipo_proveedor(uuid, numeric, date, uuid, text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.devolver_anticipo_proveedor(uuid, numeric, date, uuid, text, text, text) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cerrar_factura_proveedor_sin_pago(
  p_factura_id uuid,
  p_motivo text,
  p_comentario text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_org      uuid;
  v_estado   public.estado_proveedor_factura;
  v_deleted  timestamptz;
  v_moneda   public.moneda;
  v_aprob    public.estado_aprobacion_factura_proveedor;
  v_saldo    numeric;
  v_pago_id  uuid;
  v_uid      uuid := auth.uid();
  v_rol_ejecutor text;
  v_valid_motivos text[] := ARRAY['compensacion', 'condonacion', 'ajuste_historico', 'duplicada'];
BEGIN
  IF p_motivo IS NULL OR NOT (p_motivo = ANY(v_valid_motivos)) THEN
    RAISE EXCEPTION 'Motivo inválido. Válidos: compensacion, condonacion, ajuste_historico, duplicada.'
      USING ERRCODE = '22023';
  END IF;

  SELECT pf.organization_id, pf.estado, pf.deleted_at, pf.moneda, pf.estado_aprobacion
    INTO v_org, v_estado, v_deleted, v_moneda, v_aprob
    FROM public.proveedor_facturas pf
   WHERE pf.id = p_factura_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La factura no existe.' USING ERRCODE = 'P0002';
  END IF;
  IF v_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'La factura está en la papelera; restáurala antes.' USING ERRCODE = '22023';
  END IF;
  IF v_estado = 'Cancelada'::public.estado_proveedor_factura THEN
    RAISE EXCEPTION 'La factura ya está cancelada.' USING ERRCODE = '22023';
  END IF;
  IF v_estado = 'Pagada'::public.estado_proveedor_factura THEN
    RAISE EXCEPTION 'La factura ya está pagada.' USING ERRCODE = '22023';
  END IF;
  IF v_aprob <> 'aprobada'::public.estado_aprobacion_factura_proveedor THEN
    RAISE EXCEPTION 'La factura debe estar aprobada antes de cerrarla.' USING ERRCODE = '22023';
  END IF;

  -- Fase M: gate de rol.
  -- Bypass super_admin; en caso normal exige que el usuario pertenezca a la org
  -- de la factura Y tenga uno de los roles autorizados.
  IF public.rls_tenant_scope_ok(v_org)
     AND v_org = public.org_scope()
     AND public.has_any_role_in_org_exact(
       v_uid, ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[], v_org
     ) THEN
    v_rol_ejecutor := CASE
      WHEN public.has_role(v_uid, 'super_admin'::public.app_role) THEN 'super_admin'
      ELSE public.rol_efectivo(v_uid, v_org)::text
    END;
  ELSE
    RAISE EXCEPTION 'LC_CERRAR_FACTURA_SIN_ROL: sólo admin, admin_org, contador o tesorero pueden cerrar una factura sin pago.'
      USING ERRCODE = '42501',
            HINT = json_build_object(
              'rol_requerido', array['admin','admin_org','contador','tesorero','super_admin'],
              'factura_id', p_factura_id
            )::text;
  END IF;

  SELECT saldo INTO v_saldo
    FROM public.v_proveedor_facturas_saldo
   WHERE proveedor_factura_id = p_factura_id;

  IF COALESCE(v_saldo, 0) <= 0 THEN
    RAISE EXCEPTION 'La factura no tiene saldo pendiente que cerrar.' USING ERRCODE = '22023';
  END IF;

  -- Ajuste no monetario en la moneda de la factura: no requiere valuación ni banco.
  -- NULL satisface pagos_proveedor_tc_pos sin relajar la restricción de pagos reales.
  INSERT INTO public.pagos_proveedor(
    organization_id, proveedor_factura_id, fecha_pago, monto, moneda, tipo_cambio_usd,
    metodo_pago, referencia, notas, es_ajuste, motivo_ajuste, created_by
  ) VALUES (
    v_org, p_factura_id, public.fecha_negocio_mx(), v_saldo, v_moneda, NULL,
    'Ajuste', 'Cierre sin pago: ' || p_motivo,
    COALESCE(p_comentario, ''), true, p_motivo, v_uid
  )
  RETURNING id INTO v_pago_id;

  UPDATE public.proveedor_facturas
     SET estado = 'Pagada'::public.estado_proveedor_factura,
         updated_at = now()
   WHERE id = p_factura_id;

  INSERT INTO public.bitacora_actividad(
    organization_id, usuario_id, modulo, accion, entidad_id, detalles
  ) VALUES (
    v_org, v_uid, 'cxp', 'cerrar_sin_pago', p_factura_id,
    jsonb_build_object(
      'motivo', p_motivo,
      'saldo_ajustado', v_saldo,
      'pago_ajuste_id', v_pago_id,
      'comentario', p_comentario,
      'rol_ejecutor', v_rol_ejecutor
    )
  );

  RETURN v_pago_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.cerrar_factura_proveedor_sin_pago(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cerrar_factura_proveedor_sin_pago(uuid, text, text) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cancelar_factura_proveedor(p_factura_id uuid, p_motivo text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_estado public.estado_proveedor_factura;
  v_deleted timestamptz;
  v_org uuid;
  v_pagado numeric;
  v_ncs_canceladas int;
  v_uid uuid := auth.uid();
  v_desvinculo jsonb := '{}'::jsonb;
  v_ent uuid[];
BEGIN
  IF p_motivo IS NULL OR btrim(p_motivo) = '' THEN
    RAISE EXCEPTION 'Debes indicar un motivo de cancelación.' USING ERRCODE = '22023';
  END IF;

  SELECT estado, deleted_at, organization_id
    INTO v_estado, v_deleted, v_org
  FROM public.proveedor_facturas
  WHERE id = p_factura_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'La factura no existe.' USING ERRCODE = 'P0002';
  END IF;
  IF v_deleted IS NOT NULL THEN
    RAISE EXCEPTION 'La factura está en la papelera; restáurala antes de cancelarla.' USING ERRCODE = '22023';
  END IF;
  IF v_estado = 'Cancelada'::public.estado_proveedor_factura THEN
    RAISE EXCEPTION 'La factura ya está cancelada.' USING ERRCODE = '22023';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope()
     OR (NOT public.is_org_member(v_org) AND NOT public.has_role(v_uid, 'super_admin'::public.app_role)) THEN
    RAISE EXCEPTION 'No tienes permiso para cancelar esta factura.' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(SUM(monto), 0) INTO v_pagado
  FROM public.pagos_proveedor
  WHERE proveedor_factura_id = p_factura_id AND deleted_at IS NULL;

  IF v_pagado > 0 THEN
    RAISE EXCEPTION 'No puedes cancelar la factura: tiene pagos aplicados por %. Elimina o anula los pagos primero.', v_pagado
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.proveedor_notas_credito
     SET estado = 'Cancelada'::public.estado_nota_credito_proveedor,
         updated_at = now()
   WHERE proveedor_factura_id = p_factura_id
     AND deleted_at IS NULL
     AND estado <> 'Cancelada'::public.estado_nota_credito_proveedor;
  GET DIAGNOSTICS v_ncs_canceladas = ROW_COUNT;

  -- v13.508.2 — capturamos los documentos del buzón ANTES de cancelar: el
  -- trigger _reabrir_entrantes_factura los devuelve a "por_capturar" y borra
  -- el vínculo, así que después ya no se pueden ubicar por factura.
  SELECT array_agg(id) INTO v_ent
  FROM public.embarque_facturas_entrantes
  WHERE proveedor_factura_id = p_factura_id AND deleted_at IS NULL;

  -- Marca de sesión para permitir la transición a Cancelada.
  PERFORM set_config('app.cancelando_cxp','1', true);

  UPDATE public.proveedor_facturas
     SET estado = 'Cancelada'::public.estado_proveedor_factura,
         fecha_cancelacion = now(),
         motivo_cancelacion = btrim(p_motivo),
         cancelada_por = v_uid,
         -- BL-03: una factura cancelada no puede conservar la aprobación;
         -- sin este reset quedaba 'aprobada' y admitía pagos/anticipos en
         -- cualquier path que sólo valide estado_aprobacion.
         estado_aprobacion = 'pendiente'::public.estado_aprobacion_factura_proveedor,
         updated_at = now()
   WHERE id = p_factura_id;

  PERFORM set_config('app.cancelando_cxp','0', true);

  -- v13.505.0 — cancelar también desvincula: los conceptos de costo del
  -- embarque vuelven a "sin factura" y el expediente se suelta.
  v_desvinculo := public._cxp_desvincular_por_rechazo(p_factura_id, btrim(p_motivo));

  -- El documento del buzón queda Rechazado (no "por capturar") y sin vínculo.
  IF v_ent IS NOT NULL THEN
    UPDATE public.embarque_facturas_entrantes
       SET estado = 'rechazada',
           rechazo_motivo = btrim(p_motivo),
           proveedor_factura_id = NULL,
           capturado_por = NULL,
           updated_at = now()
     WHERE id = ANY(v_ent)
       AND deleted_at IS NULL;
  END IF;

  IF to_regclass('public.bitacora_actividad') IS NOT NULL THEN
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES
      (v_org, v_uid, 'cxp.cancelada', 'compras', p_factura_id, NULL,
       jsonb_build_object('motivo', btrim(p_motivo), 'ncs_canceladas', v_ncs_canceladas) || v_desvinculo);
  END IF;
END;
$function$;

REVOKE ALL ON FUNCTION public.cancelar_factura_proveedor(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancelar_factura_proveedor(uuid, text) TO authenticated, service_role;

-- BUG-06 (auditoría 2026-08-18): el permiso vive en la tabla, no en la RPC.
CREATE OR REPLACE FUNCTION public.guard_cxp_cancelacion_rol_financiero()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_rol public.app_role;
  -- Roles financieros autorizados a cancelar una factura de proveedor.
  c_permitidos public.app_role[] := ARRAY[
    'admin', 'super_admin', 'admin_org', 'contador', 'auxiliar_contable', 'tesorero'
  ]::public.app_role[];
BEGIN
  IF NEW.estado IS NOT DISTINCT FROM OLD.estado THEN RETURN NEW; END IF;
  IF NEW.estado <> 'Cancelada'::public.estado_proveedor_factura THEN RETURN NEW; END IF;
  -- Procesos del sistema (crons, edge functions) siguen operando.
  IF v_uid IS NULL OR auth.role() = 'service_role' THEN RETURN NEW; END IF;

  -- El rol vive en organization_members (rol_efectivo); user_roles es el fallback
  -- para roles de plataforma. Sólo mirar has_role bloqueaba a admin_org legítimos.
  v_rol := public.rol_efectivo(v_uid, NEW.organization_id);

  IF NOT public.has_any_role_in_org_exact(v_uid, c_permitidos, NEW.organization_id) THEN
    RAISE EXCEPTION 'LC_CXP_CANCELAR_FORBIDDEN: tu rol no puede cancelar facturas de proveedor.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.guard_cxp_cancelacion_rol_financiero() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_cxp_cancelacion_rol_financiero() TO service_role;

DROP TRIGGER IF EXISTS trg_cxp_cancelacion_rol_financiero ON public.proveedor_facturas;
CREATE TRIGGER trg_cxp_cancelacion_rol_financiero
  BEFORE UPDATE OF estado ON public.proveedor_facturas
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_cxp_cancelacion_rol_financiero();

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crear_clientes(p_clientes jsonb)
RETURNS SETOF public.clientes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_row jsonb;
  v_rfc text;
  v_nombre text;
  v_ids uuid[] := ARRAY[]::uuid[];
  v_id uuid;
BEGIN
  IF p_clientes IS NULL OR jsonb_typeof(p_clientes) <> 'array'
     OR jsonb_array_length(p_clientes) = 0 THEN
    RAISE EXCEPTION 'LC_CLIENTE_PAYLOAD_INVALIDO: se esperaba un arreglo de clientes'
      USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_clientes) > 1000 THEN
    RAISE EXCEPTION 'LC_CLIENTE_LOTE_EXCEDIDO: máximo 1000 clientes por llamada'
      USING ERRCODE = '22023';
  END IF;

  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  v_org := public.org_scope();
  IF v_org IS NULL OR NOT public.rls_tenant_scope_ok(v_org) THEN
    RAISE EXCEPTION 'LC_CLIENTE_SIN_ORG: no hay organización activa'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.has_any_role_in_org_exact(
    v_uid,
    ARRAY['admin'::public.app_role, 'admin_org'::public.app_role,
          'operador'::public.app_role, 'contador'::public.app_role,
          'super_admin'::public.app_role],
    v_org
  ) THEN
    RAISE EXCEPTION 'LC_CLIENTE_SIN_PERMISO: tu rol no puede dar de alta clientes'
      USING ERRCODE = '42501';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_clientes) LOOP
    v_nombre := btrim(COALESCE(v_row->>'nombre', ''));
    IF v_nombre = '' THEN
      RAISE EXCEPTION 'LC_CLIENTE_SIN_NOMBRE: la razón social es obligatoria'
        USING ERRCODE = '22023';
    END IF;

    v_rfc := upper(btrim(COALESCE(v_row->>'rfc', '')));

    -- Cliente facturable = trae RFC propio. Entonces el CFDI necesita datos
    -- fiscales completos desde el alta, no al momento de timbrar.
    IF v_rfc <> '' AND v_rfc NOT IN ('XEXX010101000', 'XAXX010101000') THEN
      IF btrim(COALESCE(v_row->>'regimen_fiscal', '')) = ''
         OR btrim(COALESCE(v_row->>'uso_cfdi_default', '')) = ''
         OR btrim(COALESCE(v_row->>'cp', '')) = ''
         OR btrim(COALESCE(v_row->>'direccion', '')) = '' THEN
        RAISE EXCEPTION 'LC_CLIENTE_FISCAL_INCOMPLETO: % lleva RFC, así que necesita régimen fiscal, uso de CFDI, código postal y dirección', v_nombre
          USING ERRCODE = '22023';
      END IF;
    END IF;

    INSERT INTO public.clientes (
      organization_id, nombre, rfc, direccion, ciudad, estado, cp, contacto,
      telefono, email, regimen_fiscal, uso_cfdi_default, dias_credito,
      limite_credito_mxn, sin_comision,
      requiere_autorizacion_cotizacion, requiere_autorizacion_proforma
    ) VALUES (
      v_org,
      v_nombre,
      v_rfc,
      btrim(COALESCE(v_row->>'direccion', '')),
      btrim(COALESCE(v_row->>'ciudad', '')),
      btrim(COALESCE(v_row->>'estado', '')),
      btrim(COALESCE(v_row->>'cp', '')),
      btrim(COALESCE(v_row->>'contacto', '')),
      btrim(COALESCE(v_row->>'telefono', '')),
      lower(btrim(COALESCE(v_row->>'email', ''))),
      NULLIF(btrim(COALESCE(v_row->>'regimen_fiscal', '')), ''),
      NULLIF(btrim(COALESCE(v_row->>'uso_cfdi_default', '')), ''),
      COALESCE((v_row->>'dias_credito')::int, 0),
      NULLIF(v_row->>'limite_credito_mxn', '')::numeric,
      COALESCE((v_row->>'sin_comision')::boolean, false),
      COALESCE((v_row->>'requiere_autorizacion_cotizacion')::boolean, false),
      COALESCE((v_row->>'requiere_autorizacion_proforma')::boolean, false)
    ) RETURNING id INTO v_id;

    v_ids := array_append(v_ids, v_id);
  END LOOP;

  INSERT INTO public.bitacora_actividad (
    organization_id, usuario_id, usuario_email, accion, modulo,
    entidad_id, entidad_nombre, detalles
  ) VALUES (
    v_org, v_uid, (SELECT email FROM auth.users WHERE id = v_uid),
    'cliente.alta', 'clientes', v_ids[1],
    (SELECT nombre FROM public.clientes WHERE id = v_ids[1]),
    jsonb_build_object('cantidad', array_length(v_ids, 1))
  );

  RETURN QUERY SELECT * FROM public.clientes WHERE id = ANY(v_ids);
END;
$function$;

REVOKE ALL ON FUNCTION public.crear_clientes(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.crear_clientes(jsonb) FROM anon;
GRANT EXECUTE ON FUNCTION public.crear_clientes(jsonb) TO authenticated, service_role;
REVOKE INSERT ON TABLE public.clientes FROM authenticated;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.soft_delete_record(_table text, _id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _org uuid;
  _uid uuid := auth.uid();
  _deps bigint;
  _estado text;
BEGIN
  IF NOT public.is_soft_delete_table(_table) THEN
    RAISE EXCEPTION 'Tabla no permitida para soft delete: %', _table;
  END IF;
  IF _uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;

  EXECUTE format('SELECT organization_id FROM public.%I WHERE id = $1 AND deleted_at IS NULL', _table)
    INTO _org USING _id;
  IF _org IS NULL THEN
    RAISE EXCEPTION 'Registro no encontrado o ya borrado';
  END IF;
  IF NOT public.rls_tenant_scope_ok(_org) OR _org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FUERA_DE_SCOPE: el registro pertenece a otra organización';
  END IF;
  IF NOT public.has_any_role_in_org_exact(
    _uid,
    ARRAY['super_admin','admin','admin_org','operador']::public.app_role[],
    _org
  ) THEN
    RAISE EXCEPTION 'Permisos insuficientes';
  END IF;

  IF _table = 'clientes' THEN
    -- QA-R2 D-03: sólo estados vivos/no terminales cuentan como dependencia:
    -- embarques Cancelados y cotizaciones en Borrador no bloquean la baja.
    SELECT
      (SELECT count(*) FROM public.embarques e
        WHERE e.cliente_id = _id AND e.deleted_at IS NULL
          AND e.estado <> 'Cancelado')
      + (SELECT count(*) FROM public.facturas f WHERE f.cliente_id = _id AND f.deleted_at IS NULL)
      + (SELECT count(*) FROM public.cotizaciones c
        WHERE c.cliente_id = _id AND c.deleted_at IS NULL
          AND c.estado <> 'Borrador')
      INTO _deps;
  ELSIF _table = 'embarques' THEN
    SELECT
      (SELECT count(*) FROM public.facturas f WHERE f.embarque_id = _id AND f.deleted_at IS NULL)
      + (SELECT count(*) FROM public.proveedor_facturas pf
         WHERE pf.embarque_id = _id AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada')
      INTO _deps;
  ELSIF _table = 'facturas' THEN
    SELECT f.estado::text INTO _estado FROM public.facturas f WHERE f.id = _id;
    IF _estado IS DISTINCT FROM 'Borrador' THEN
      RAISE EXCEPTION 'LC_BAJA_CON_DEPENDENCIAS: sólo facturas en Borrador pueden eliminarse; cancela o sustituye el CFDI'
        USING ERRCODE = 'P0001';
    END IF;
  END IF;

  IF COALESCE(_deps, 0) > 0 THEN
    RAISE EXCEPTION 'LC_BAJA_CON_DEPENDENCIAS: el registro tiene % dependencias vivas', _deps
      USING ERRCODE = 'P0001';
  END IF;

  EXECUTE format('UPDATE public.%I SET deleted_at = now(), deleted_by = $1 WHERE id = $2', _table)
    USING _uid, _id;
END
$function$;

REVOKE ALL ON FUNCTION public.soft_delete_record(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.soft_delete_record(text, uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_pago_cliente_lote(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_org uuid;
  v_cliente_id uuid := (p_payload->>'cliente_id')::uuid;
  v_fecha date := COALESCE((p_payload->>'fecha_pago')::date, public.fecha_negocio_mx());
  v_moneda public.moneda := (p_payload->>'moneda')::public.moneda;
  v_tc numeric := NULLIF(p_payload->>'tipo_cambio_usd','')::numeric;
  -- Ola 5 · RG4-5: importe real recibido del cliente (nuevo en el payload).
  v_importe numeric := NULLIF(p_payload->>'importe_recibido','')::numeric;
  v_forma text := COALESCE(NULLIF(TRIM(p_payload->>'forma_pago'), ''), '03');
  v_referencia text := COALESCE(NULLIF(TRIM(p_payload->>'referencia'), ''), '');
  v_cuenta_id uuid := NULLIF(p_payload->>'cuenta_bancaria_id','')::uuid;
  v_notas text := COALESCE(p_payload->>'notas','');
  -- Ola 11 · RNF-01: llave de idempotencia del cliente (opcional).
  v_request_id uuid := NULLIF(p_payload->>'request_id','')::uuid;
  v_cached jsonb;
  v_intento jsonb;
  v_intento_anterior jsonb;
  v_reparto jsonb;
  v_resp jsonb;
  v_cuenta public.cuentas_bancarias;
  v_cliente_nombre text;
  v_total numeric := 0;
  v_lote_id uuid;
  v_renglon jsonb;
  v_factura_id uuid;
  v_monto numeric;
  v_saldo numeric;
  v_fecha_emision date;
  v_pago_id uuid;
  v_n int := 0;
  v_pagos jsonb := '[]'::jsonb;
  v_email text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'No autenticado' USING ERRCODE = '42501';
  END IF;

  SELECT organization_id, nombre INTO v_org, v_cliente_nombre
  FROM public.clientes WHERE id = v_cliente_id AND deleted_at IS NULL;

  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_CLIENTE_NO_EXISTE: El cliente no existe.';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_CLIENTE_OTRA_ORG: El cliente pertenece a otra organización.';
  END IF;

  -- Ola 8 + FIX B-6: rol financiero por membresía en la organización del
  -- cliente, con la lista EXACTA previa al piloto {admin, admin_org,
  -- super_admin, contador, tesorero} y SIN expansión de jerarquía:
  -- `auxiliar_contable` queda fuera por decisión conservadora.
  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[],
       v_org) THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_SIN_ROL: Sólo administración, contabilidad o tesorería pueden registrar cobros en lote.'
      USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(jsonb_agg(
    jsonb_build_array((r->>'factura_id')::uuid, ROUND(COALESCE((r->>'monto')::numeric, 0), 2))
    ORDER BY (r->>'factura_id')::uuid, (r->>'monto')::numeric), '[]'::jsonb)
  INTO v_reparto
  FROM jsonb_array_elements(COALESCE(p_payload->'renglones', '[]'::jsonb)) r;
  v_intento := jsonb_build_array(v_org, v_cliente_id, v_fecha, v_moneda, v_tc,
    ROUND(v_importe, 2), v_forma, v_referencia, v_cuenta_id, v_notas, v_reparto);

  v_cached := public.idempotency_claim(v_request_id, 'registrar_pago_cliente_lote');
  IF v_cached IS NOT NULL THEN
    IF COALESCE((v_cached->>'__idempotency_pending')::boolean, false) THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_EN_PROCESO: Este cobro en lote ya está en proceso; verifica el historial antes de reintentar.'
        USING ERRCODE = '42501';
    END IF;
    v_intento_anterior := v_cached->'intento';
    IF v_intento_anterior IS NULL THEN
      -- Antes de guardar la huella, recuperar sólo desde el lote y su reparto persistidos.
      SELECT jsonb_build_array(l.organization_id, l.cliente_id, l.fecha_pago, l.moneda,
        l.tipo_cambio_usd, ROUND(l.monto_total, 2), l.forma_pago, l.referencia, l.cuenta_bancaria_id, l.notas,
        (SELECT jsonb_agg(jsonb_build_array(p.factura_id, ROUND(p.monto, 2)) ORDER BY p.factura_id)
          FROM public.pagos_factura p
          WHERE p.lote_id = l.id AND p.organization_id = v_org AND p.deleted_at IS NULL))
      INTO v_intento_anterior
      FROM public.pagos_factura_lote l
      WHERE l.id = (v_cached->>'lote_id')::uuid AND l.organization_id = v_org
        AND l.created_by = v_uid AND l.deleted_at IS NULL;
    END IF;
    IF v_intento_anterior IS DISTINCT FROM v_intento THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_INTENTO_DISTINTO: Este intento ya se usó con otros datos. Revisa el lote en el historial antes de registrar otra operación.'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_cached - 'intento';
  END IF;

  -- Ola 11 · RFE-02/RNF-03: misma regla que el cobro individual (FE-03).
  IF v_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_FECHA_FUTURA: La fecha del cobro no puede ser futura.'
      USING ERRCODE = '42501';
  END IF;

  -- Ola 11 · RFE-03 (patrón FE-01): lote extranjero sin TC no se registra.
  IF v_moneda <> 'MXN'::public.moneda AND (v_tc IS NULL OR v_tc <= 0) THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_TC_REQUERIDO: No hay tipo de cambio disponible para un cobro en %; reintenta cuando el servicio de tipos de cambio responda.', v_moneda
      USING ERRCODE = '42501';
  END IF;

  IF v_cuenta_id IS NOT NULL THEN
    SELECT * INTO v_cuenta FROM public.cuentas_bancarias
    WHERE id = v_cuenta_id AND deleted_at IS NULL FOR UPDATE;

    IF v_cuenta.id IS NULL THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_CUENTA_INVALIDA: La cuenta bancaria no existe o está dada de baja.';
    END IF;
    IF v_cuenta.organization_id <> v_org THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_CUENTA_OTRA_ORG: La cuenta bancaria pertenece a otra organización.';
    END IF;
    IF NOT COALESCE(v_cuenta.activa, false) THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_CUENTA_INACTIVA: La cuenta bancaria está inactiva.';
    END IF;
    IF v_cuenta.moneda <> v_moneda THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_CUENTA_DIVISA: La cuenta está en % y el cobro en %.', v_cuenta.moneda, v_moneda;
    END IF;
  END IF;

  -- Ola 5 · RG4-6: una misma factura no puede aparecer dos veces.
  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    GROUP BY (r->>'factura_id')
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_FACTURA_DUPLICADA: Hay facturas repetidas en el lote; cada factura sólo puede aparecer una vez.'
      USING ERRCODE = '42501';
  END IF;

  -- Validación de renglones: tenancy, cliente, moneda y saldo real por factura.
  -- BL-13 (migración 20260817143000): los locks FOR UPDATE se toman en orden
  -- determinista (factura_id), no en el orden del payload; dos lotes
  -- concurrentes con las mismas facturas en orden distinto hacían deadlock.
  FOR v_renglon IN
    SELECT r FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) AS r
    ORDER BY (r->>'factura_id')::uuid
  LOOP
    v_factura_id := (v_renglon->>'factura_id')::uuid;
    v_monto := ROUND(COALESCE((v_renglon->>'monto')::numeric, 0), 2);

    IF v_monto <= 0 THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_MONTO_INVALIDO: Cada factura del lote debe tener un importe mayor a cero.';
    END IF;

    -- Ola 1: las notas de crédito se restan CONVERTIDAS a la moneda de la
    -- factura (canon `public.nc_aplicadas_en_moneda_factura`); antes se sumaba
    -- `nc.monto` en crudo y una NC en USD inflaba el saldo de una factura MXN.
    SELECT
      f.total
      - COALESCE((SELECT SUM(pf.monto_aplicado_factura) FROM public.pagos_factura pf
                   WHERE pf.factura_id = f.id AND pf.deleted_at IS NULL
                     -- N7 (v13.823.390): REP cancelado = pago ANULADO, no
                     -- consume saldo (canon public.pago_rep_anulado).
                     AND NOT public.pago_rep_anulado(pf.estado_rep)), 0)
      - public.nc_aplicadas_en_moneda_factura(f.id),
      f.fecha_emision
      INTO v_saldo, v_fecha_emision
    FROM public.facturas f
    WHERE f.id = v_factura_id
      AND f.deleted_at IS NULL
      AND f.organization_id = v_org
      AND f.cliente_id = v_cliente_id
      AND f.moneda = v_moneda
    FOR UPDATE OF f;

    IF v_saldo IS NULL THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_FACTURA_INVALIDA: Una de las facturas no existe, no es del cliente seleccionado o está en otra moneda.';
    END IF;

    -- Ola 11 · RFE-02/RNF-03: no cobros anteriores a la emisión (aging/REP).
    IF v_fecha < v_fecha_emision THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_FECHA_PREVIA_EMISION: La fecha del cobro es anterior a la emisión de una de las facturas del lote.'
        USING ERRCODE = '42501';
    END IF;

    -- BUG-15: tolerancia unificada con el trigger tg_pago_factura_no_sobrepago
    -- (0.005 = medio centavo). Antes 0.009 aquí y 0.005 en el trigger: la RPC
    -- aceptaba sobrepagos que el trigger luego rechazaba.
    IF v_monto > ROUND(v_saldo, 2) + 0.005 THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_EXCEDE_SALDO: El importe aplicado a una factura excede su saldo pendiente.';
    END IF;

    v_total := v_total + v_monto;
    v_n := v_n + 1;
  END LOOP;

  IF v_n < 2 THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_MINIMO_FACTURAS: Un cobro en lote requiere al menos dos facturas.';
  END IF;

  -- Ola 5 · RG4-5: el reparto debe cuadrar EXACTAMENTE con el importe recibido.
  IF v_importe IS NULL OR v_importe <= 0 THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_IMPORTE_REQUERIDO: Captura el importe recibido del cliente.'
      USING ERRCODE = '42501';
  END IF;
  -- Ola 11 · RNF-02: exacto tras ROUND a 2 decimales (antes tolerancia 0.01,
  -- discrepante con los 0.009 del cliente y con el mensaje "EXACTO").
  IF ROUND(v_importe, 2) IS DISTINCT FROM ROUND(v_total, 2) THEN
    RAISE EXCEPTION 'LC_COBRO_LOTE_IMPORTE_NO_CUADRA: El reparto (%) no cuadra con el importe recibido (%); no se permite sobrante sin asignar.', v_total, v_importe
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.pagos_factura_lote
    (organization_id, cliente_id, fecha_pago, moneda, monto_total, tipo_cambio_usd,
     forma_pago, referencia, cuenta_bancaria_id, notas, created_by)
  VALUES
    (v_org, v_cliente_id, v_fecha, v_moneda, v_total, v_tc,
     v_forma, v_referencia, v_cuenta_id, v_notas, v_uid)
  RETURNING id INTO v_lote_id;

  FOR v_renglon IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'renglones','[]'::jsonb)) LOOP
    v_factura_id := (v_renglon->>'factura_id')::uuid;
    v_monto := ROUND(COALESCE((v_renglon->>'monto')::numeric, 0), 2);

    INSERT INTO public.pagos_factura
      (organization_id, factura_id, fecha_pago, monto, moneda, tipo_cambio,
       monto_aplicado_factura, forma_pago, referencia, notas, created_by, lote_id)
    VALUES
      -- Ola 11 · RBD-08: el pago individual guarda el TC del lote en moneda
      -- extranjera (garantizado > 0 por LC_COBRO_LOTE_TC_REQUERIDO); en MXN
      -- se conserva 1 como antes.
      (v_org, v_factura_id, v_fecha, v_monto, v_moneda,
       CASE WHEN v_moneda = 'MXN'::public.moneda THEN 1 ELSE v_tc END,
       v_monto, v_forma, v_referencia, v_notas, v_uid, v_lote_id)
    RETURNING id INTO v_pago_id;

    v_pagos := v_pagos || jsonb_build_object('pago_id', v_pago_id, 'factura_id', v_factura_id);
  END LOOP;

  IF v_cuenta_id IS NOT NULL THEN
    INSERT INTO public.bbva_movimientos
      (organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
       cargo, abono, hash_dedupe, estado_conciliacion,
       pago_factura_lote_id, conciliado_por, conciliado_at, importado_por)
    VALUES
      (v_org, v_cuenta_id, v_fecha,
       'Cobro en lote (' || v_n || ' facturas) — ' || COALESCE(v_cliente_nombre, 'cliente'),
       v_referencia, 0, v_total, 'cobro-lote-' || v_lote_id::text, 'Conciliado',
       v_lote_id, v_uid, now(), v_uid);
  END IF;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_org, v_uid, COALESCE(v_email,''), 'registrar_pago_cliente_lote', 'facturacion',
            v_lote_id, 'Cobro en lote ' || v_lote_id::text,
            jsonb_build_object('cliente_id', v_cliente_id, 'monto_total', v_total,
                               'importe_recibido', v_importe,
                               'moneda', v_moneda, 'facturas', v_n,
                               'cuenta_bancaria_id', v_cuenta_id, 'referencia', v_referencia));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en registrar_pago_cliente_lote: % %', SQLSTATE, SQLERRM;
  END;

  v_resp := jsonb_build_object('lote_id', v_lote_id, 'monto_total', v_total, 'pagos', v_pagos);
  -- Ola 11 · RNF-01: almacena la respuesta para los reintentos con la
  -- misma llave (no-op cuando request_id viene NULL).
  PERFORM public.idempotency_store(v_request_id, v_resp || jsonb_build_object('intento', v_intento));
  RETURN v_resp;
END;
$function$;

REVOKE ALL ON FUNCTION public.registrar_pago_cliente_lote(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_cliente_lote(jsonb) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.programar_pago_proveedor(
  p_factura_id uuid,
  p_fecha date DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid      uuid := auth.uid();
  v_factura  public.proveedor_facturas;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_NO_AUTENTICADO: inicia sesión para programar el pago' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_factura
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL
   FOR UPDATE;

  IF v_factura.id IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura de proveedor no existe o fue eliminada' USING ERRCODE = 'P0001';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_factura.organization_id)
     OR v_factura.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: la factura pertenece a otra organización' USING ERRCODE = '42501';
  END IF;

  -- Roles EXACTOS y dentro de la organización de la factura (sin jerarquías).
  IF NOT public.has_any_role_in_org_exact(
    v_uid, ARRAY['admin','admin_org','tesorero','contador','super_admin']::public.app_role[], v_factura.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_SOD_VIOLATION: tu rol no puede programar pagos en esta organización' USING ERRCODE = '42501';
  END IF;

  IF v_factura.estado = 'Cancelada'::estado_proveedor_factura THEN
    RAISE EXCEPTION 'LC_CXP_CANCELADA: no se puede programar el pago de una factura cancelada' USING ERRCODE = 'P0001';
  END IF;

  IF p_fecha IS NOT NULL AND v_factura.fecha_emision IS NOT NULL AND p_fecha < v_factura.fecha_emision THEN
    RAISE EXCEPTION 'LC_CXP_FECHA_PROGRAMADA_INVALIDA: la fecha programada (%) no puede ser anterior a la emisión (%)',
      p_fecha, v_factura.fecha_emision USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.proveedor_facturas
     SET fecha_programada_pago = p_fecha, updated_at = now()
   WHERE id = p_factura_id;

  RETURN p_factura_id;
END;
$$;

REVOKE ALL ON FUNCTION public.programar_pago_proveedor(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.programar_pago_proveedor(uuid, date) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.cancelar_liquidacion_comision(p_liquidacion_id uuid, p_motivo text)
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

  IF COALESCE(TRIM(p_motivo), '') = '' THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_MOTIVO_REQUERIDO: Captura el motivo de la cancelación.'
      USING ERRCODE = '42501';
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

  -- YG-02: rol financiero POR MEMBRESÍA en la org dueña de la liquidación.
  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['admin','admin_org','super_admin','contador','tesorero']::public.app_role[],
       v_row.organization_id) THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_SIN_ROL: Sólo administración, contabilidad o tesorería pueden cancelar liquidaciones.'
      USING ERRCODE = '42501';
  END IF;

  IF v_row.estado = 'Cancelada' THEN
    RETURN v_row;
  END IF;

  IF v_row.fecha_pago IS NOT NULL THEN
    RAISE EXCEPTION 'LC_LIQUIDACION_PAGADA_NO_CANCELABLE: La liquidación ya fue pagada; registra el ajuste en la siguiente liquidación.'
      USING ERRCODE = '42501';
  END IF;

  -- M4 (v13.823.384): se revierten SÓLO las porciones recuperadas por ESTA
  -- liquidación. No se borran: quedan marcadas, así el rastro de auditoría se
  -- conserva y la deuda pendiente vuelve a su monto anterior por sí sola.
  UPDATE public.comisiones_recuperaciones
     SET revertida_at = now(),
         revertida_por = v_uid
   WHERE liquidacion_id = p_liquidacion_id
     AND revertida_at IS NULL;

  -- YG-03: cada comisión regresa a su estado previo. El fallback cubre filas
  -- legacy sin `estado_previo_liquidacion` capturado. Las comisiones con
  -- recuperación PARCIAL nunca se ligaron a la liquidación, así que siguen
  -- "Por recuperar" sin tocarse.
  UPDATE public.comisiones_devengadas
     SET estado = COALESCE(
           estado_previo_liquidacion,
           CASE WHEN estado = 'Cancelada' THEN 'Por recuperar'::public.estado_comision
                ELSE 'Devengada'::public.estado_comision END),
         estado_previo_liquidacion = NULL,
         liquidacion_id = NULL,
         updated_at = now()
   WHERE liquidacion_id = p_liquidacion_id
     AND estado IN ('Liquidada', 'Cancelada');

  UPDATE public.liquidaciones_comision
     SET estado = 'Cancelada',
         cancelada_at = now(),
         cancelada_por = v_uid,
         motivo_cancelacion = TRIM(p_motivo),
         updated_at = now()
   WHERE id = p_liquidacion_id
  RETURNING * INTO v_row;

  BEGIN
    SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
    INSERT INTO public.bitacora_actividad
      (organization_id, usuario_id, usuario_email, accion, modulo, entidad_id, entidad_nombre, detalles)
    VALUES (v_row.organization_id, v_uid, COALESCE(v_email,''), 'cancelar_liquidacion_comision', 'comisiones',
            v_row.id, 'Liquidación ' || v_row.periodo,
            jsonb_build_object('motivo', TRIM(p_motivo), 'total_mxn', v_row.total_mxn));
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'bitacora insert failed en cancelar_liquidacion_comision: % %', SQLSTATE, SQLERRM;
  END;

  RETURN v_row;
END;
$function$;

REVOKE ALL ON FUNCTION public.cancelar_liquidacion_comision(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancelar_liquidacion_comision(uuid, text) TO authenticated, service_role;

--> statement-breakpoint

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
  -- BL-09: cursor de recálculo de comisiones pendientes.
  v_pago_recalc uuid;
  v_recalculadas int := 0;
BEGIN
  IF v_uid IS NULL AND NOT v_automatico THEN
    RAISE EXCEPTION 'No autenticado';
  END IF;
  SELECT * INTO v_emb FROM embarques WHERE id = p_embarque_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embarque no encontrado';
  END IF;
  -- DEFECTO 1: el rol se valida EN LA ORG DEL EMBARQUE (v_emb.organization_id),
  -- no de forma global. super_admin sigue autorizado globalmente por la
  -- semántica ya embebida en has_any_role_in_org_exact.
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
    'totales', jsonb_build_object(
      'cxc_total', (SELECT COALESCE(sum(total),0) FROM facturas WHERE embarque_id = p_embarque_id AND deleted_at IS NULL AND estado <> 'Cancelada'),
      'cxp_total', (SELECT COALESCE(sum(total),0) FROM proveedor_facturas WHERE embarque_id = p_embarque_id AND deleted_at IS NULL AND estado <> 'Cancelada'),
      'seguros_prima_total', (SELECT COALESCE(sum(prima),0) FROM seguros_embarque WHERE embarque_id = p_embarque_id AND deleted_at IS NULL)
    )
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

REVOKE ALL ON FUNCTION public._cerrar_embarque_confirmado(uuid, boolean) FROM PUBLIC, anon, authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.current_user_client_ids()
 RETURNS SETOF uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT cu.cliente_id
  FROM public.client_users cu
  JOIN public.clientes c
    ON c.id = cu.cliente_id
   AND c.organization_id = cu.organization_id
   AND c.deleted_at IS NULL
  WHERE cu.user_id = auth.uid();
$function$;

REVOKE ALL ON FUNCTION public.current_user_client_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_user_client_ids() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.revocar_usuario_portal_cliente(p_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_cliente uuid;
  v_org uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'LC_NO_AUTENTICADO: inicia sesión para revocar accesos'
      USING ERRCODE = '42501';
  END IF;

  SELECT cu.cliente_id, c.organization_id
    INTO v_cliente, v_org
  FROM public.client_users cu
  JOIN public.clientes c ON c.id = cu.cliente_id
  WHERE cu.id = p_id;

  IF v_cliente IS NULL THEN
    RAISE EXCEPTION 'LC_PORTAL_VINCULO_INEXISTENTE: el acceso ya no existe'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_org)
     OR v_org IS DISTINCT FROM public.org_scope()
     OR NOT public.has_any_role_in_org_exact(
       v_uid, ARRAY['super_admin','admin','admin_org','operador']::app_role[], v_org) THEN
    RAISE EXCEPTION 'LC_PORTAL_SIN_PERMISO: requiere un rol administrativo en la organización del cliente'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.client_users WHERE id = p_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.revocar_usuario_portal_cliente(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revocar_usuario_portal_cliente(uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.crm_vincular_cotizacion_cliente_pricing(
  p_cotizacion_id uuid, p_oportunidad_id uuid, p_solicitud_id uuid, p_tarifa_id uuid
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_c public.cotizaciones%ROWTYPE;
  v_o public.crm_oportunidades%ROWTYPE;
  v_s public.crm_solicitudes_pricing%ROWTYPE;
  v_t public.costeo_tarifas%ROWTYPE;
  v_e public.crm_etapas_pipeline%ROWTYPE;
  v_catalog jsonb;
  v_updated_at timestamptz;
  v_historical boolean;
  v_fecha_carga date;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'LC_SIN_SESION' USING ERRCODE='42501';
  END IF;
  IF p_cotizacion_id IS NULL OR p_oportunidad_id IS NULL OR p_solicitud_id IS NULL OR p_tarifa_id IS NULL THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_INCOMPLETO' USING ERRCODE='22023';
  END IF;

  -- Policies and authorization helper bodies are pinned to reviewed 5f8270a.
  -- Changes fail closed; regenerate/review with RLS equivalence tests before upgrade.
  SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname) INTO v_catalog
    FROM pg_catalog.pg_policies p WHERE schemaname='public'
    AND tablename IN ('clientes','costeo_agentes','costeo_tarifas','cotizaciones','crm_etapas_pipeline','crm_oportunidades','crm_solicitudes_pricing','organization_members');
  IF v_catalog IS DISTINCT FROM $policies$[{"cmd":"DELETE","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND es_admin_catalogo(( SELECT auth.uid() AS uid)))","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"Admin catalog delete clientes","schemaname":"public","with_check":null},{"cmd":"SELECT","qual":"(( SELECT has_role(( SELECT auth.uid() AS uid), 'cliente'::app_role) AS has_role) AND (id IN ( SELECT current_user_client_ids() AS current_user_client_ids)))","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"Cliente read own clientes","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"clientes","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"SELECT","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'cliente'::app_role) AS has_role)))","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"Tenant read clientes","schemaname":"public","with_check":null},{"cmd":"UPDATE","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'contador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"Tenant update clientes","schemaname":"public","with_check":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'contador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))"},{"cmd":"SELECT","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role))","roles":["authenticated"],"tablename":"clientes","permissive":"PERMISSIVE","policyname":"Tenant viewer clientes","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"costeo_agentes","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"SELECT","qual":"(EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_agentes.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))","roles":["authenticated"],"tablename":"costeo_agentes","permissive":"PERMISSIVE","policyname":"costeo_agentes_select_org","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_agentes.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))","roles":["public"],"tablename":"costeo_agentes","permissive":"PERMISSIVE","policyname":"costeo_agentes_write_org","schemaname":"public","with_check":"((EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_agentes.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))"},{"cmd":"DELETE","qual":"((NOT has_role(( SELECT auth.uid() AS uid), 'agente_carga'::app_role)) OR (estado_aprobacion = ANY (ARRAY['borrador'::text, 'rechazada'::text])))","roles":["authenticated"],"tablename":"costeo_tarifas","permissive":"RESTRICTIVE","policyname":"Agente borra solo tarifas no aprobadas","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"(has_role(( SELECT auth.uid() AS uid), 'agente_carga'::app_role) AND (agente_id = current_agente_id()) AND (organization_id = current_agente_org()))","roles":["authenticated"],"tablename":"costeo_tarifas","permissive":"PERMISSIVE","policyname":"Agente escribe own tarifas","schemaname":"public","with_check":"(has_role(( SELECT auth.uid() AS uid), 'agente_carga'::app_role) AND (agente_id = current_agente_id()) AND (organization_id = current_agente_org()) AND (estado_aprobacion = ANY (ARRAY['borrador'::text, 'rechazada'::text])))"},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"costeo_tarifas","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"SELECT","qual":"(EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_tarifas.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))","roles":["authenticated"],"tablename":"costeo_tarifas","permissive":"PERMISSIVE","policyname":"costeo_tarifas_select_org","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_tarifas.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))","roles":["public"],"tablename":"costeo_tarifas","permissive":"PERMISSIVE","policyname":"costeo_tarifas_write_org","schemaname":"public","with_check":"((EXISTS ( SELECT 1\n   FROM organization_members m\n  WHERE ((m.organization_id = costeo_tarifas.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))"},{"cmd":"SELECT","qual":"((deleted_at IS NULL) AND has_role(( SELECT auth.uid() AS uid), 'cliente'::app_role) AND (cliente_id IN ( SELECT current_user_client_ids() AS current_user_client_ids)))","roles":["authenticated"],"tablename":"cotizaciones","permissive":"PERMISSIVE","policyname":"Cliente read own cotizaciones","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"cotizaciones","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"ALL","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT puede_escribir_cotizaciones(( SELECT auth.uid() AS uid)) AS puede_escribir_cotizaciones))","roles":["authenticated"],"tablename":"cotizaciones","permissive":"PERMISSIVE","policyname":"Tenant CRUD cotizaciones","schemaname":"public","with_check":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT puede_escribir_cotizaciones(( SELECT auth.uid() AS uid)) AS puede_escribir_cotizaciones))"},{"cmd":"SELECT","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role))","roles":["authenticated"],"tablename":"cotizaciones","permissive":"PERMISSIVE","policyname":"Tenant viewer cotizaciones","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"crm_etapas_pipeline","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"ALL","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)) AND (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)))","roles":["authenticated"],"tablename":"crm_etapas_pipeline","permissive":"PERMISSIVE","policyname":"Tenant admin crm_etapas_pipeline","schemaname":"public","with_check":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)) AND (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)))"},{"cmd":"SELECT","qual":"((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))","roles":["authenticated"],"tablename":"crm_etapas_pipeline","permissive":"PERMISSIVE","policyname":"Tenant read crm_etapas_pipeline","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))","roles":["authenticated"],"tablename":"crm_oportunidades","permissive":"RESTRICTIVE","policyname":"Scope tenant activo super admin","schemaname":"public","with_check":"((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))"},{"cmd":"ALL","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))","roles":["authenticated"],"tablename":"crm_oportunidades","permissive":"PERMISSIVE","policyname":"Staff CRUD crm_oportunidades","schemaname":"public","with_check":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))"},{"cmd":"SELECT","qual":"(((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role))","roles":["authenticated"],"tablename":"crm_oportunidades","permissive":"PERMISSIVE","policyname":"Tenant viewer crm_oportunidades","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'vendedor'::app_role) AS has_role) AND (vendedor_id = ( SELECT auth.uid() AS uid)))","roles":["authenticated"],"tablename":"crm_oportunidades","permissive":"PERMISSIVE","policyname":"Vendedor own crm_oportunidades","schemaname":"public","with_check":"((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'vendedor'::app_role) AS has_role) AND (vendedor_id = ( SELECT auth.uid() AS uid)))"},{"cmd":"INSERT","qual":null,"roles":["authenticated"],"tablename":"crm_solicitudes_pricing","permissive":"PERMISSIVE","policyname":"crm_sol_pricing_crear","schemaname":"public","with_check":"((organization_id = org_scope()) AND (estado = 'borrador'::text))"},{"cmd":"UPDATE","qual":"((organization_id = org_scope()) AND (((estado = 'borrador'::text) AND (created_by = ( SELECT auth.uid() AS uid))) OR _crm_es_pricing(organization_id)))","roles":["authenticated"],"tablename":"crm_solicitudes_pricing","permissive":"PERMISSIVE","policyname":"crm_sol_pricing_editar","schemaname":"public","with_check":"(organization_id = org_scope())"},{"cmd":"SELECT","qual":"(organization_id = org_scope())","roles":["authenticated"],"tablename":"crm_solicitudes_pricing","permissive":"PERMISSIVE","policyname":"crm_sol_pricing_leer","schemaname":"public","with_check":null},{"cmd":"ALL","qual":"rls_tenant_scope_ok(organization_id)","roles":["authenticated"],"tablename":"crm_solicitudes_pricing","permissive":"RESTRICTIVE","policyname":"crm_solicitudes_pricing_tenant_restrictive","schemaname":"public","with_check":"rls_tenant_scope_ok(organization_id)"},{"cmd":"ALL","qual":"is_org_admin(( SELECT auth.uid() AS uid), organization_id)","roles":["authenticated"],"tablename":"organization_members","permissive":"PERMISSIVE","policyname":"Org admins manage own org members","schemaname":"public","with_check":"is_org_admin(( SELECT auth.uid() AS uid), organization_id)"},{"cmd":"ALL","qual":"( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)","roles":["authenticated"],"tablename":"organization_members","permissive":"PERMISSIVE","policyname":"Super admins manage members","schemaname":"public","with_check":"( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)"},{"cmd":"SELECT","qual":"((user_id = ( SELECT auth.uid() AS uid)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role))","roles":["authenticated"],"tablename":"organization_members","permissive":"PERMISSIVE","policyname":"Users read own memberships","schemaname":"public","with_check":null}]$policies$::jsonb THEN
    RAISE EXCEPTION 'LC_PRICING_ACL_DRIFT' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('signature',p.oid::regprocedure::text,
    'source_md5',md5(p.prosrc),'config',p.proconfig,'security_definer',p.prosecdef,
    'volatility',p.provolatile) ORDER BY p.oid::regprocedure::text) INTO v_catalog
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND p.proname IN ('_crm_es_pricing','current_agente_id','current_agente_org','current_user_client_ids','current_user_org_id','default_user_org_id','es_admin_catalogo','get_user_org_ids','has_role','is_org_admin','is_org_member','org_scope','puede_escribir_cotizaciones','rls_tenant_scope_ok','roles_jerarquia');
  IF v_catalog IS DISTINCT FROM $helpers$[{"config":["search_path=public"],"signature":"_crm_es_pricing(uuid)","source_md5":"9712ff3986b38c8c69918c3b2bfd3d9e","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"current_agente_id()","source_md5":"e78c421a6384475f8ff90aad18e6a1ec","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"current_agente_org()","source_md5":"e1ae96bc348feaa34313802621c837e1","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"current_user_client_ids()","source_md5":"6663cc9c7ed5cfae860a89a1daf4a5a1","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"current_user_org_id()","source_md5":"8ae92929010ad9d586e7fcc033443c92","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"default_user_org_id()","source_md5":"86ebf4f6d06138fd93c9c201b3fde611","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"es_admin_catalogo(uuid)","source_md5":"3dcbffcd27fdccb6514d56edbb68e62a","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"get_user_org_ids(uuid)","source_md5":"a14933dceef9739a9e351dbdfcf4ea7c","volatility":"s","security_definer":false},{"config":["search_path=public"],"signature":"has_role(uuid,app_role)","source_md5":"978b46d0f372e2715710482b0e15247c","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"is_org_admin(uuid,uuid)","source_md5":"c4c0810cc8a7060585fc96e20746d3b2","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"is_org_member(uuid)","source_md5":"cb3b222b94be33a45916863643576934","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"org_scope()","source_md5":"7c33bde220e8debd95ca9e3be3e8f30e","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"puede_escribir_cotizaciones(uuid)","source_md5":"1c14f940ee4f07e2710b5ff45b163c2c","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"rls_tenant_scope_ok(uuid)","source_md5":"59dddd53956cd142cb142266bbe6430c","volatility":"s","security_definer":true},{"config":["search_path=public"],"signature":"roles_jerarquia(app_role)","source_md5":"0319faa0f75b5caa86e2eef8f6df157f","volatility":"i","security_definer":false}]$helpers$::jsonb THEN
    RAISE EXCEPTION 'LC_PRICING_ACL_DRIFT' USING ERRCODE='42501';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('clientes','costeo_agentes','costeo_tarifas','cotizaciones','crm_etapas_pipeline','crm_oportunidades','crm_solicitudes_pricing','organization_members')
      AND (NOT c.relrowsecurity OR NOT has_table_privilege('authenticated',c.oid,'SELECT')))
     OR NOT has_table_privilege('authenticated','public.cotizaciones','UPDATE')
     OR NOT has_table_privilege('authenticated','public.crm_oportunidades','UPDATE') THEN
    RAISE EXCEPTION 'LC_PRICING_ACL_DRIFT' USING ERRCODE='42501';
  END IF;

  -- Generated exact SELECT + UPDATE USING + UPDATE WITH CHECK policy predicates.
  SELECT * INTO v_c FROM public.cotizaciones
    WHERE id=p_cotizacion_id AND deleted_at IS NULL
      AND (((((deleted_at IS NULL) AND has_role(auth.uid(), 'cliente'::app_role) AND (cliente_id IN ( SELECT current_user_client_ids() AS current_user_client_ids)))) OR ((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT puede_escribir_cotizaciones(( SELECT auth.uid() AS uid)) AS puede_escribir_cotizaciones))) OR ((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT puede_escribir_cotizaciones(( SELECT auth.uid() AS uid)) AS puede_escribir_cotizaciones)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))))
      AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT puede_escribir_cotizaciones(( SELECT auth.uid() AS uid)) AS puede_escribir_cotizaciones)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))))
    FOR UPDATE;
  IF NOT FOUND OR NOT public.is_org_member(v_c.organization_id)
    OR NOT public.rls_tenant_scope_ok(v_c.organization_id)
    OR v_c.organization_id IS DISTINCT FROM public.org_scope()
    OR NOT public.puede_escribir_cotizaciones() THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_NO_AUTORIZADO' USING ERRCODE='42501';
  END IF;
  IF v_c.cliente_id IS NULL OR v_c.es_prospecto IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'LC_PRICING_REQUIERE_CLIENTE' USING ERRCODE='22023';
  END IF;
  -- Cotización then opportunity follows quote→CRM triggers. Request then tariff
  -- follows crm_aplicar_tarifa_tarifario. Row locks recheck data after waits.
  SELECT * INTO v_o FROM public.crm_oportunidades
    WHERE id=p_oportunidad_id AND organization_id=v_c.organization_id AND deleted_at IS NULL
      AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) OR ((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role))) OR (((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'vendedor'::app_role) AS has_role) AND (vendedor_id = ( SELECT auth.uid() AS uid))))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) OR (((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'vendedor'::app_role) AS has_role) AND (vendedor_id = ( SELECT auth.uid() AS uid))))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))))
      AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (( SELECT has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'operador'::app_role) AS has_role) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) OR (((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'vendedor'::app_role) AS has_role) AND (vendedor_id = ( SELECT auth.uid() AS uid))))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id))))
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_NO_AUTORIZADO' USING ERRCODE='42501';
  END IF;
  IF v_o.cliente_id IS DISTINCT FROM v_c.cliente_id THEN
    RAISE EXCEPTION 'LC_PRICING_CLIENTE_INCOMPATIBLE' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.clientes WHERE id=v_c.cliente_id AND organization_id=v_c.organization_id
    AND deleted_at IS NULL AND ((((( SELECT has_role(( SELECT auth.uid() AS uid), 'cliente'::app_role) AS has_role) AND (id IN ( SELECT current_user_client_ids() AS current_user_client_ids)))) OR ((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND (NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'cliente'::app_role) AS has_role)))) OR ((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) AND ( SELECT has_role(( SELECT auth.uid() AS uid), 'viewer'::app_role) AS has_role)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_NO_AUTORIZADO' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_s FROM public.crm_solicitudes_pricing
    WHERE id=p_solicitud_id AND organization_id=v_c.organization_id AND deleted_at IS NULL
      AND ((((organization_id = org_scope()))) AND (rls_tenant_scope_ok(organization_id))) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_NO_AUTORIZADO' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_t FROM public.costeo_tarifas
    WHERE id=p_tarifa_id AND organization_id=v_c.organization_id
      AND ((((has_role(( SELECT auth.uid() AS uid), 'agente_carga'::app_role) AND (agente_id = current_agente_id()) AND (organization_id = current_agente_org()))) OR ((EXISTS ( SELECT 1
   FROM organization_members m
  WHERE ((m.organization_id = costeo_tarifas.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) OR (((EXISTS ( SELECT 1
   FROM organization_members m
  WHERE ((m.organization_id = costeo_tarifas.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_NO_AUTORIZADO' USING ERRCODE='42501';
  END IF;
  IF v_s.oportunidad_id IS DISTINCT FROM v_o.id
    OR (v_s.tarifa_tarifario_id IS DISTINCT FROM v_t.id AND v_t.solicitud_pricing_id IS DISTINCT FROM v_s.id)
    OR v_c.tarifa_id IS DISTINCT FROM v_t.id THEN
    RAISE EXCEPTION 'LC_PRICING_ORIGEN_INCOMPATIBLE' USING ERRCODE='22023';
  END IF;
  v_historical := v_c.pricing_solicitud_id IS NOT NULL;
  IF v_c.oportunidad_id IS NOT NULL OR v_historical THEN
    IF v_c.oportunidad_id IS DISTINCT FROM v_o.id OR v_c.pricing_solicitud_id IS DISTINCT FROM v_s.id THEN
      RAISE EXCEPTION 'LC_COT_VINCULO_CONFIRMADO' USING ERRCODE='22023';
    END IF;
    -- Historical acknowledgement, NOT a fresh offer or eligibility certificate.
    RETURN jsonb_build_object('oportunidad_id',v_o.id,'cliente_id',v_c.cliente_id,
      'solicitud_id',v_s.id,'tarifa_id',v_t.id,'updated_at',v_c.updated_at,'ya_ligada',true);
  END IF;
  IF v_c.estado NOT IN ('Borrador','Solicitada') OR v_c.embarque_id IS NOT NULL THEN
    RAISE EXCEPTION 'LC_PRICING_COTIZACION_NO_EDITABLE' USING ERRCODE='22023';
  END IF;
  IF v_s.estado IS DISTINCT FROM 'respondida' THEN
    RAISE EXCEPTION 'LC_PRICING_SOLICITUD_NO_RESPONDIDA' USING ERRCODE='22023';
  END IF;
  SELECT * INTO v_e FROM public.crm_etapas_pipeline
    WHERE id=v_o.etapa_id AND organization_id=v_c.organization_id AND deleted_at IS NULL
      AND ((((((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)) AND (has_role(( SELECT auth.uid() AS uid), 'admin'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'admin_org'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'gerente_comercial'::app_role) OR has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role)))) OR (((organization_id = ( SELECT current_user_org_id() AS current_user_org_id)) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) FOR SHARE;
  IF NOT FOUND OR v_e.activa IS DISTINCT FROM true OR v_e.tipo IS DISTINCT FROM 'abierta'::public.crm_etapa_tipo THEN
    RAISE EXCEPTION 'LC_PRICING_OPORTUNIDAD_NO_ELEGIBLE' USING ERRCODE='22023';
  END IF;
  IF v_o.moneda IS DISTINCT FROM v_c.moneda::text THEN
    RAISE EXCEPTION 'LC_CRM_MONEDA_INCOMPATIBLE' USING ERRCODE='22023';
  END IF;
  -- La nueva vinculación comparte la ventana inclusiva de la solicitud.
  v_fecha_carga := greatest(public.fecha_negocio_mx(), v_s.fecha_tentativa_carga);
  IF v_t.estado IS DISTINCT FROM 'vigente' OR v_t.estado_aprobacion IS DISTINCT FROM 'vigente'
    OR (v_t.vigente_desde IS NOT NULL AND v_t.vigente_desde > v_fecha_carga)
    OR (v_t.vigente_hasta IS NOT NULL AND v_t.vigente_hasta < v_fecha_carga) THEN
    RAISE EXCEPTION 'LC_TARIFA_NO_VIGENTE' USING ERRCODE='22023';
  END IF;
  PERFORM 1 FROM public.costeo_agentes WHERE id=v_t.agente_id
    AND organization_id=v_c.organization_id AND activo IS TRUE
    AND ((((EXISTS ( SELECT 1
   FROM organization_members m
  WHERE ((m.organization_id = costeo_agentes.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)))))) OR (((EXISTS ( SELECT 1
   FROM organization_members m
  WHERE ((m.organization_id = costeo_agentes.organization_id) AND (m.user_id = ( SELECT auth.uid() AS uid)) AND ((m.role)::text = ANY (ARRAY['admin'::text, 'admin_org'::text, 'gerente_operaciones'::text, 'ejecutivo_pricing'::text, 'operador'::text, 'coordinador_logistico'::text]))))) OR ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)))) AND (((NOT ( SELECT has_role(( SELECT auth.uid() AS uid), 'super_admin'::app_role) AS has_role)) OR rls_tenant_scope_ok(organization_id)))) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_TARIFA_NO_VIGENTE' USING ERRCODE='22023';
  END IF;
  UPDATE public.cotizaciones SET oportunidad_id=v_o.id, pricing_solicitud_id=v_s.id, updated_at=now()
    WHERE id=v_c.id RETURNING updated_at INTO v_updated_at;
  RETURN jsonb_build_object('oportunidad_id',v_o.id,'cliente_id',v_c.cliente_id,
    'solicitud_id',v_s.id,'tarifa_id',v_t.id,'updated_at',v_updated_at,'ya_ligada',false);
END;
$function$;
ALTER FUNCTION public.crm_vincular_cotizacion_cliente_pricing(uuid,uuid,uuid,uuid) OWNER TO postgres;
-- Conservar los permisos de ejecución revisados del catálogo en cada entorno.

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.pnl_financiero_embarque(_embarque_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  _tc_usd numeric; _tc_eur numeric; _org uuid;
  _base jsonb;
  -- Audit132: local reader state only; no helper/RPC or persisted valuation.
  _invoice record; _note record; _line_income record;
  _nc_conceptos jsonb; _nc_base numeric; _nc_base_factura numeric;
  _nc_moneda text; _nc_tc numeric; _factura_moneda text; _factura_tc numeric;
  _fnc_data jsonb := '[]'; _net_data jsonb := '[]';
  _detail_data jsonb := '{}'; _detail_rows jsonb := '[]';
  _factor numeric; _tagged numeric; _shipment numeric; _tc_doc numeric;
  -- Audit144: read-only attribution; never manufacture historical lineage.
  _nc_line record; _note_credit numeric; _line_credit numeric;
  _running_base numeric; _running_doc numeric; _previous_doc numeric;
  _note_total_doc numeric; _all_credit_doc numeric; _note_credit_mxn numeric; _invoice_credit_mxn numeric;
  _note_detail jsonb; _invoice_proportional boolean;
  _subtotal numeric; _credit numeric; _net numeric; _net_mxn numeric;
  _credit_mxn numeric; _line_mxn numeric; _detail_sum numeric;
  _income_total numeric := 0; _pending_total numeric := 0;
  _invoice_bad boolean; _invoice_valued boolean; _income_overflow boolean := false;
  _line_name text; _nc_count bigint; _tagged_shipments bigint;
  _invoice_count bigint := 0; _active_nc bigint := 0; _nc_no_base bigint := 0;
  _nc_no_value bigint := 0; _invoice_no_value bigint := 0;
  _proportional bigint := 0; _overflows bigint := 0;
  _income_incomplete boolean;
  -- Audit 148 exact documentary coverage; private state, no new callable API.
  _cov_policy record; _cov_invoice record; _cov_org uuid;
  _cov_a numeric; _cov_s numeric; _cov_n numeric; _cov_c numeric;
  _cov_p numeric; _cov_r numeric; _cov_tc numeric; _cov_fx numeric;
  _cov_usd numeric; _cov_eur numeric; _cov_base_mxn numeric;
  _cov_bad boolean; _cov_negative boolean; _cov_full boolean;
  _cov_state text;
  _cov_data jsonb := '[]';

BEGIN
  SELECT COALESCE(tipo_cambio_usd,0), COALESCE(tipo_cambio_eur,0), organization_id
    INTO _tc_usd, _tc_eur, _org
  FROM public.embarques WHERE id = _embarque_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Embarque % no encontrado', _embarque_id;
  END IF;
  IF auth.uid() IS NOT NULL AND (
    NOT public.rls_tenant_scope_ok(_org)
    OR _org IS DISTINCT FROM public.org_scope()
    OR NOT public.puede_ver_costos_cotizacion(auth.uid())
  ) THEN
    RAISE EXCEPTION 'Sin acceso al embarque %', _embarque_id USING ERRCODE='42501';
  END IF;

  -- Keep invoice membership and gross attribution; NC lines use exact lineage. Every
  -- numeric operation introduced by the income path is guarded per document;
  -- an unknown NC never silently becomes a valid zero discount.
  FOR _invoice IN
    SELECT fa.* FROM public.facturas fa
    WHERE fa.deleted_at IS NULL
      AND fa.organization_id = _org
      AND fa.estado::text NOT IN ('Borrador','Cancelada','Sustituida')
      AND (fa.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.conceptos_factura cf
        WHERE cf.factura_id = fa.id AND cf.deleted_at IS NULL
          AND cf.embarque_id = _embarque_id))
    ORDER BY fa.id
  LOOP
    _invoice_bad := false; _invoice_proportional := false;
    _factor := NULL; _subtotal := NULL; _net := NULL; _net_mxn := NULL;
    _credit := 0; _all_credit_doc := 0; _invoice_credit_mxn := 0; _nc_count := 0; _tc_doc := NULL; _tagged_shipments := 0;
    _factura_moneda := _invoice.moneda::text;
    _factura_tc := _invoice.tipo_cambio;
    BEGIN
      SELECT coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id IS NOT NULL),0),
             coalesce(sum(coalesce(cf.total,0)) FILTER (WHERE cf.embarque_id = _embarque_id),0),
             count(DISTINCT cf.embarque_id)
        INTO _tagged, _shipment, _tagged_shipments
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL;
      _factor := CASE WHEN _tagged > 0 THEN _shipment / _tagged
        WHEN _invoice.embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END;
      IF _factor::text IN ('NaN','Infinity','-Infinity')
        OR _tagged::text IN ('NaN','Infinity','-Infinity')
        OR _shipment::text IN ('NaN','Infinity','-Infinity') THEN _factor := NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _overflows := _overflows + 1;
    END;
    IF _factor <= 0 THEN CONTINUE; END IF;
    _invoice_count := _invoice_count + 1;
    BEGIN
      SELECT t.tc INTO _tc_doc FROM public.tc_para_documento(
        _invoice.fecha_emision, _factura_moneda, _factura_tc,
        CASE WHEN _factura_moneda = 'EUR' THEN _tc_eur ELSE _tc_usd END) t;
      IF _factor IS NOT NULL AND _invoice.subtotal IS NOT NULL
        AND _invoice.subtotal::text NOT IN ('NaN','Infinity','-Infinity')
        AND _factura_moneda IN ('MXN','USD','EUR')
        AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
          AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
        _subtotal := round(_invoice.subtotal * _factor,2);
        -- Validate invoice -> MXN even when no NC exists or its net is zero.
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc);
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _subtotal := NULL; _net_mxn := NULL; _overflows := _overflows + 1;
    END;
    _invoice_bad := _net_mxn IS NULL;
    FOR _note IN SELECT n.* FROM public.factura_notas_credito n
      WHERE n.factura_id = _invoice.id AND n.deleted_at IS NULL
        AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
    LOOP
      _active_nc := _active_nc + 1; _nc_count := _nc_count + 1;
      _nc_conceptos := _note.conceptos;
      _nc_moneda := _note.moneda::text; _nc_tc := _note.tipo_cambio;
-- Local block for an EXISTING PL/pgSQL reader. This is not a new function/RPC.
-- Input: _nc_conceptos jsonb. Output: _nc_base numeric (NULL = unknown).
-- The NC draft persists its discount in precio_unitario; never discount twice.
-- Non-economic metadata (taxes, description, lineage) does not set this base.
<<credit132_parse_base>>
DECLARE
  _line jsonb;
  _q_text text;
  _p_text text;
  _q numeric;
  _p numeric;
  _sum numeric := 0;
  _decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
BEGIN
  _nc_base := NULL;
  IF jsonb_typeof(_nc_conceptos) IS DISTINCT FROM 'array' THEN
    EXIT credit132_parse_base;
  END IF;
  IF jsonb_array_length(_nc_conceptos) = 0 THEN
    EXIT credit132_parse_base;
  END IF;
  FOR _line IN SELECT value FROM jsonb_array_elements(_nc_conceptos) LOOP
    IF jsonb_typeof(_line) IS DISTINCT FROM 'object'
      OR coalesce(jsonb_typeof(_line->'cantidad'),'null') NOT IN ('number','string')
      OR coalesce(jsonb_typeof(_line->'precio_unitario'),'null') NOT IN ('number','string') THEN
      EXIT credit132_parse_base;
    END IF;
    _q_text := btrim(_line->>'cantidad');
    _p_text := btrim(_line->>'precio_unitario');
    IF _q_text !~ _decimal OR _p_text !~ _decimal THEN
      EXIT credit132_parse_base;
    END IF;
    _q := _q_text::numeric;
    _p := _p_text::numeric;
    IF _q <= 0 OR _p < 0 THEN
      EXIT credit132_parse_base;
    END IF;
    -- Match subtotalLinea: round AFTER multiplication, separately per line.
    -- Cast, multiplication, rounding and total overflow all fail closed below.
    _sum := _sum + round(_q * _p, 2);
  END LOOP;
  _nc_base := _sum;
EXCEPTION
  WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    _nc_base := NULL;
END credit132_parse_base;
-- Local block for an EXISTING PL/pgSQL reader. This is not a new function/RPC.
-- Inputs: _nc_base numeric, _nc_moneda text, _nc_tc numeric,
--         _factura_moneda text, _factura_tc numeric.
-- Output: _nc_base_factura numeric. NULL must propagate into incompleteness.
-- The existing helper returns 0 for invalid TC: validate BEFORE calling it.
<<credit132_convert_base>>
BEGIN
  _nc_base_factura := NULL;
  IF _nc_base IS NULL OR _nc_base < 0
    OR _nc_base::text IN ('NaN','Infinity','-Infinity')
    OR coalesce(_nc_moneda,'') NOT IN ('MXN','USD','EUR')
    OR coalesce(_factura_moneda,'') NOT IN ('MXN','USD','EUR') THEN
    EXIT credit132_convert_base;
  END IF;
  IF _nc_moneda <> _factura_moneda THEN
    IF _nc_moneda <> 'MXN' AND (
      _nc_tc IS NULL OR _nc_tc <= 1
      OR _nc_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
    IF _factura_moneda <> 'MXN' AND (
      _factura_tc IS NULL OR _factura_tc <= 1
      OR _factura_tc::text IN ('NaN','Infinity','-Infinity')) THEN
      EXIT credit132_convert_base;
    END IF;
  END IF;
  _nc_base_factura := public.nc_convertida_a_moneda_factura(
    _nc_base, _nc_moneda, _nc_tc, _factura_moneda, _factura_tc);
EXCEPTION
  WHEN numeric_value_out_of_range THEN
    _nc_base_factura := NULL;
END credit132_convert_base;

      _credit_mxn := NULL;
      _note_credit := 0; _note_credit_mxn := 0; _note_detail := '[]';
      _note_total_doc := _nc_base_factura;
      _running_base := 0; _previous_doc := 0;
      IF _nc_base IS NULL THEN _nc_no_base := _nc_no_base + 1; END IF;
      BEGIN
        -- The reviewed132 parser/conversion above validate the WHOLE note first.
        -- An invalid line never leaves a partially credited, apparently known NC.
        IF _nc_base_factura IS NOT NULL THEN
          FOR _nc_line IN
            SELECT cf.id AS source_id, cf.embarque_id,
                   lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
                   round((l->>'cantidad')::numeric * (l->>'precio_unitario')::numeric,2) AS base
            FROM jsonb_array_elements(_nc_conceptos) WITH ORDINALITY AS lines(l,position)
            LEFT JOIN public.conceptos_factura cf
              ON cf.id = CASE WHEN lower(btrim(l->>'concepto_factura_id'))
                   ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                 THEN lower(btrim(l->>'concepto_factura_id'))::uuid END
              AND cf.factura_id = _invoice.id AND cf.organization_id = _org
              AND _invoice.organization_id = _org AND _note.organization_id = _org
              AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.embarques e
                WHERE e.id = cf.embarque_id AND e.organization_id = _org AND e.deleted_at IS NULL)
            ORDER BY lines.position
          LOOP
            -- Cumulative conversion preserves132's full converted note exactly.
            -- Never round/convert each tiny line independently then add it up.
            _running_base := _running_base + _nc_line.base;
            _running_doc := CASE WHEN _running_base = _nc_base THEN _nc_base_factura
              ELSE public.nc_convertida_a_moneda_factura(
                _running_base,_nc_moneda,_nc_tc,_factura_moneda,_factura_tc) END;
            _line_credit := CASE WHEN _nc_line.source_id IS NULL
              THEN _running_doc * _factor - _previous_doc * _factor
              ELSE _running_doc - _previous_doc END;
            _line_mxn := NULL;
            IF _factura_moneda = 'MXN' OR (_tc_doc > 1
              AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
              -- Allocate the rounded GLOBAL invoice debit before shipment filtering.
              -- All line debits telescope to132's full converted invoice net; tiny
              -- FX residues follow persisted JSON order instead of being duplicated.
              _line_mxn := (public.a_mxn(_invoice.subtotal-_all_credit_doc-_previous_doc,_factura_moneda,_tc_doc,_tc_doc)
                - public.a_mxn(_invoice.subtotal-_all_credit_doc-_running_doc,_factura_moneda,_tc_doc,_tc_doc))
                * CASE WHEN _nc_line.source_id IS NULL THEN _factor ELSE 1::numeric END;
            END IF;
            _previous_doc := _running_doc;
            IF _nc_line.source_id IS NULL THEN
              -- Missing, malformed, orphaned or inconsistent lineage stays provisional.
              -- This also warns for a legacy single-shipment invoice: its concept is unknown.
              _invoice_proportional := true;
            ELSIF _nc_line.embarque_id <> _embarque_id THEN
              CONTINUE; -- The selected credit must never reduce a different shipment.
            END IF;
            _note_credit := _note_credit + _line_credit;
            _note_credit_mxn := _note_credit_mxn + _line_mxn;
            _note_detail := _note_detail || jsonb_build_array(jsonb_build_object(
              'concepto',CASE WHEN _nc_line.source_id IS NULL THEN '(nota de crédito)' ELSE _nc_line.concepto END,
              'monto_mxn',_line_mxn));
          END LOOP;
          _nc_base_factura := _note_credit;
          IF _note_credit IS NOT NULL AND (_factura_moneda = 'MXN' OR (_tc_doc > 1
            AND _tc_doc::text NOT IN ('NaN','Infinity','-Infinity'))) THEN
            _credit_mxn := _note_credit_mxn;
          END IF;
          IF _credit_mxn IS NOT NULL AND _credit IS NOT NULL THEN
            DECLARE
              next_credit numeric; next_mxn numeric; next_all numeric;
            BEGIN
              -- Publish all accumulators together only after every sum succeeds.
              next_credit := _credit + _note_credit;
              next_mxn := _invoice_credit_mxn + _note_credit_mxn;
              next_all := _all_credit_doc + _note_total_doc;
              _credit := next_credit; _invoice_credit_mxn := next_mxn; _all_credit_doc := next_all;
            END;
          END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _nc_base_factura := NULL; _credit_mxn := NULL;
        _overflows := _overflows + 1;
      END;
      IF _nc_base IS NOT NULL AND _credit_mxn IS NULL THEN
        _nc_no_value := _nc_no_value + 1;
      END IF;
      IF _credit_mxn IS NULL THEN
        -- Discard partial details if any conversion/operation was indeterminate.
        _note_detail := jsonb_build_array(jsonb_build_object(
          'concepto','(nota de crédito)','monto_mxn',NULL));
      END IF;
      _fnc_data := _fnc_data || _note_detail;
    END LOOP;
    IF _invoice_proportional THEN _proportional := _proportional + 1; END IF;
    BEGIN
      IF NOT _invoice_bad THEN
        _net := _subtotal - _credit;
        _net_mxn := public.a_mxn(_subtotal,_factura_moneda,_tc_doc,_tc_doc) - _invoice_credit_mxn;
        _income_total := _income_total + _net_mxn;
      END IF;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _net := NULL; _net_mxn := NULL; _invoice_bad := true;
      _income_overflow := true; _overflows := _overflows + 1;
    END;
    _net_data := _net_data || jsonb_build_array(jsonb_build_object(
      'id',_invoice.id,'moneda',_factura_moneda,'estado',_invoice.estado,
      'tc_doc',_tc_doc,'monto',_net,'monto_mxn',_net_mxn));
    -- Fiscal receivable is separate from untaxed P&L. Collection has no line lineage.
    <<receivable_lineage>>
    DECLARE
      r_line record; r_note record; r_item jsonb; r_key text; r_cf uuid;
      r_debts jsonb := '{}'; r_note_lines jsonb; r_entry jsonb;
      r_balance numeric; r_pending numeric; r_amount numeric; r_base numeric;
      r_iva numeric; r_isr numeric; r_retiva numeric; r_gross numeric;
      r_bases numeric := 0; r_gross_total numeric := 0; r_net_total numeric := 0;
      r_note_total numeric; r_running numeric; r_previous numeric; r_converted numeric;
      r_positive bigint; r_shipments bigint; r_single uuid; r_rows bigint;
      r_type text; r_value text; r_field text;
      r_decimal constant text := '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$';
    BEGIN
      IF _invoice.estado::text NOT IN ('Emitida','Vencida','Parcialmente pagada','Por timbrar') THEN
        EXIT receivable_lineage;
      END IF;
      r_pending := NULL;
      <<attribute_receivable>>
      BEGIN
        IF _invoice_bad OR _invoice.organization_id IS DISTINCT FROM _org THEN EXIT attribute_receivable; END IF;
        r_balance := public.saldo_factura(_invoice.id);
        IF r_balance IS NULL OR r_balance::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        IF r_balance <= 0 THEN r_pending := 0; EXIT attribute_receivable; END IF;
        -- A wholly single-shipment invoice needs no inferred concept/payment split.
        SELECT count(*),count(DISTINCT cf.embarque_id),min(cf.embarque_id::text)::uuid
          INTO r_rows,r_shipments,r_single
        FROM public.conceptos_factura cf
        WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL;
        IF (r_shipments=0 AND _invoice.embarque_id=_embarque_id)
          OR (r_shipments=1 AND r_single=_embarque_id AND NOT EXISTS (
            SELECT 1 FROM public.conceptos_factura cf WHERE cf.factura_id=_invoice.id
              AND cf.deleted_at IS NULL AND (cf.embarque_id IS NULL OR cf.organization_id IS DISTINCT FROM _org))) THEN
          r_pending := r_balance; EXIT attribute_receivable;
        END IF;
        IF r_rows=0 OR _invoice.subtotal IS NULL OR _invoice.total IS NULL
          OR _invoice.subtotal::text IN ('NaN','Infinity','-Infinity')
          OR _invoice.total::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
        FOR r_line IN SELECT cf.* FROM public.conceptos_factura cf
          WHERE cf.factura_id=_invoice.id AND cf.deleted_at IS NULL ORDER BY cf.id
        LOOP
          IF r_line.organization_id IS DISTINCT FROM _org OR r_line.embarque_id IS NULL
            OR NOT EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=r_line.embarque_id
              AND e.organization_id=_org AND e.deleted_at IS NULL) THEN EXIT attribute_receivable; END IF;
          r_type := r_line.tipo_iva;
          r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
            WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
          r_base := r_line.total; r_isr := coalesce(r_line.monto_ret_isr,0); r_retiva := coalesce(r_line.monto_ret_iva,0);
          IF r_iva IS NULL OR (r_line.tasa_iva_aplicada IS NOT NULL AND r_line.tasa_iva_aplicada<>r_iva)
            OR r_base IS NULL OR r_base<0 OR r_isr<0 OR r_retiva<0
            OR r_base::text IN ('NaN','Infinity','-Infinity') OR r_isr::text IN ('NaN','Infinity','-Infinity')
            OR r_retiva::text IN ('NaN','Infinity','-Infinity') THEN EXIT attribute_receivable; END IF;
          r_gross := r_base+round(r_base*r_iva,2)-r_isr-r_retiva;
          IF r_gross<0 THEN EXIT attribute_receivable; END IF;
          r_bases := r_bases+r_base; r_gross_total := r_gross_total+r_gross;
          r_key := r_line.embarque_id::text;
          r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb(coalesce((r_debts->>r_key)::numeric,0)+r_gross));
        END LOOP;
        -- Never distribute an undocumented tax/rounding residue across shipments.
        IF r_bases<>_invoice.subtotal OR r_gross_total<>_invoice.total THEN EXIT attribute_receivable; END IF;
        FOR r_note IN SELECT n.* FROM public.factura_notas_credito n
          WHERE n.factura_id=_invoice.id AND n.deleted_at IS NULL
            AND n.estado::text IN ('Timbrada','Aplicada') ORDER BY n.id
        LOOP
          IF r_note.organization_id IS DISTINCT FROM _org OR jsonb_typeof(r_note.conceptos) IS DISTINCT FROM 'array'
            OR jsonb_array_length(r_note.conceptos)=0 OR r_note.monto IS NULL OR r_note.monto<0
            OR r_note.monto::text IN ('NaN','Infinity','-Infinity')
            OR coalesce(r_note.moneda::text,'') NOT IN ('MXN','USD','EUR') THEN EXIT attribute_receivable; END IF;
          IF r_note.moneda::text<>_factura_moneda AND (
            (r_note.moneda::text<>'MXN' AND (r_note.tipo_cambio IS NULL OR r_note.tipo_cambio<=1
              OR r_note.tipo_cambio::text IN ('NaN','Infinity','-Infinity')))
            OR (_factura_moneda<>'MXN' AND (_factura_tc IS NULL OR _factura_tc<=1
              OR _factura_tc::text IN ('NaN','Infinity','-Infinity')))) THEN EXIT attribute_receivable; END IF;
          r_note_lines := '[]'; r_note_total := 0;
          FOR r_item IN SELECT value FROM jsonb_array_elements(r_note.conceptos)
          LOOP
            IF jsonb_typeof(r_item) IS DISTINCT FROM 'object' THEN EXIT attribute_receivable; END IF;
            FOREACH r_field IN ARRAY ARRAY['cantidad','precio_unitario'] LOOP
              r_value := btrim(r_item->>r_field);
              IF coalesce(jsonb_typeof(r_item->r_field),'null') NOT IN ('number','string')
                OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
            END LOOP;
            IF (r_item->>'cantidad')::numeric<=0 OR (r_item->>'precio_unitario')::numeric<0 THEN EXIT attribute_receivable; END IF;
            r_base := round((r_item->>'cantidad')::numeric*(r_item->>'precio_unitario')::numeric,2);
            r_type := r_item->>'tipo_iva';
            r_iva := CASE r_type WHEN 'gravado_16' THEN .16 WHEN 'gravado_8' THEN .08
              WHEN 'tasa_0' THEN 0 WHEN 'exento' THEN 0 WHEN 'no_objeto' THEN 0 END;
            IF r_iva IS NULL THEN EXIT attribute_receivable; END IF;
            r_isr := 0; r_retiva := 0;
            FOREACH r_field IN ARRAY ARRAY['tasa_iva','tasa_ret_isr','tasa_ret_iva'] LOOP
              IF coalesce(jsonb_typeof(r_item->r_field),'null')='null' THEN CONTINUE; END IF;
              r_value := btrim(r_item->>r_field);
              IF jsonb_typeof(r_item->r_field) NOT IN ('number','string') OR r_value !~ r_decimal THEN EXIT attribute_receivable; END IF;
              r_amount := r_value::numeric;
              IF r_amount<0 THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_iva' AND r_amount<>r_iva THEN EXIT attribute_receivable; END IF;
              IF r_field='tasa_ret_isr' THEN r_isr:=r_amount; END IF;
              IF r_field='tasa_ret_iva' THEN r_retiva:=r_amount; END IF;
            END LOOP;
            r_gross := r_base+round(r_base*r_iva,2)-round(r_base*r_isr,2)-round(r_base*r_retiva,2);
            IF r_gross<0 THEN EXIT attribute_receivable; END IF;
            r_cf := NULL; r_key := NULL;
            IF lower(btrim(r_item->>'concepto_factura_id')) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
              r_cf := lower(btrim(r_item->>'concepto_factura_id'))::uuid;
            END IF;
            SELECT cf.embarque_id::text INTO r_key FROM public.conceptos_factura cf
              WHERE cf.id=r_cf AND cf.factura_id=_invoice.id AND cf.organization_id=_org
                AND cf.deleted_at IS NULL AND cf.embarque_id IS NOT NULL
                AND EXISTS (SELECT 1 FROM public.embarques e WHERE e.id=cf.embarque_id
                  AND e.organization_id=_org AND e.deleted_at IS NULL);
            IF r_key IS NULL OR NOT (r_debts ? r_key) THEN EXIT attribute_receivable; END IF;
            r_note_total := r_note_total+r_gross;
            r_note_lines := r_note_lines||jsonb_build_array(jsonb_build_object('shipment',r_key,'gross',r_gross));
          END LOOP;
          -- NC.monto is fiscal gross. Do not rescale base or guess a tax rate.
          IF r_note_total<>r_note.monto THEN EXIT attribute_receivable; END IF;
          r_running := 0; r_previous := 0;
          FOR r_entry IN SELECT value FROM jsonb_array_elements(r_note_lines) LOOP
            r_running := r_running+(r_entry->>'gross')::numeric;
            r_converted := public.nc_convertida_a_moneda_factura(r_running,r_note.moneda::text,
              r_note.tipo_cambio,_factura_moneda,_factura_tc);
            r_key := r_entry->>'shipment';
            r_debts := jsonb_set(r_debts,ARRAY[r_key],to_jsonb((r_debts->>r_key)::numeric-(r_converted-r_previous)));
            r_previous := r_converted;
          END LOOP;
        END LOOP;
        IF EXISTS (SELECT 1 FROM jsonb_each_text(r_debts) d WHERE d.value::numeric<0
          OR d.value IN ('NaN','Infinity','-Infinity')) THEN EXIT attribute_receivable; END IF;
        SELECT sum(d.value::numeric),count(*) FILTER (WHERE d.value::numeric>0)
          INTO r_net_total,r_positive FROM jsonb_each_text(r_debts) d;
        r_amount := coalesce((r_debts->>_embarque_id::text)::numeric,0);
        IF r_net_total IS NULL OR r_balance>r_net_total THEN EXIT attribute_receivable; END IF;
        IF r_amount=0 THEN r_pending:=0;
        ELSIF r_balance=r_net_total THEN r_pending:=r_amount; -- no active collection
        ELSIF r_positive=1 THEN r_pending:=r_balance; -- sole remaining debtor
        END IF; -- otherwise collection has no shipment lineage: unknown, not proration
      END attribute_receivable;
      _pending_total := _pending_total+public.a_mxn(r_pending,_factura_moneda,_tc_doc,_tc_doc);
      IF _pending_total::text IN ('NaN','Infinity','-Infinity') THEN _pending_total:=NULL; END IF;
    EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
      -- Unknown debt must not invalidate independently verified sale income.
      _pending_total := NULL;
    END receivable_lineage;
    -- Preserve positive line attribution; attributed NC details below reconcile
    -- to the same exact/provisional debit as the headline, including NULLs.
    _invoice_valued := NOT _invoice_bad;
    FOR _line_income IN
      SELECT lower(trim(coalesce(nullif(cf.descripcion,''),'(sin concepto)'))) AS concepto,
             cf.total, cf.embarque_id
      FROM public.conceptos_factura cf
      WHERE cf.factura_id = _invoice.id AND cf.deleted_at IS NULL
        AND (cf.embarque_id = _embarque_id OR cf.embarque_id IS NULL)
    LOOP
      _line_mxn := NULL;
      BEGIN
        IF coalesce(_line_income.total,0)::text IN ('NaN','Infinity','-Infinity') THEN
          _invoice_bad := true;
        END IF;
        IF _invoice_valued AND coalesce(_line_income.total,0)::text
          NOT IN ('NaN','Infinity','-Infinity') THEN
          _line_mxn := public.a_mxn(coalesce(_line_income.total,0)
            * CASE WHEN _line_income.embarque_id = _embarque_id THEN 1::numeric ELSE _factor END,
            _factura_moneda,_tc_doc,_tc_doc);
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range THEN
        _invoice_bad := true; _overflows := _overflows + 1;
      END;
      _detail_rows := _detail_rows || jsonb_build_array(jsonb_build_object(
        'concepto',_line_income.concepto,'real_mxn',_line_mxn));
    END LOOP;
    IF _invoice_bad THEN _invoice_no_value := _invoice_no_value + 1; END IF;
  END LOOP;
  _detail_rows := _detail_rows || coalesce((SELECT jsonb_agg(jsonb_build_object(
    'concepto',n.concepto,'real_mxn',-n.monto_mxn))
    FROM jsonb_to_recordset(_fnc_data) n(concepto text,monto_mxn numeric)),'[]'::jsonb);
  FOR _line_income IN SELECT * FROM jsonb_to_recordset(_detail_rows)
    AS x(concepto text,real_mxn numeric)
  LOOP
    _line_name := _line_income.concepto;
    BEGIN
      _detail_sum := CASE WHEN _detail_data ? _line_name
        THEN (_detail_data->>_line_name)::numeric ELSE 0::numeric END;
      _detail_sum := _detail_sum + _line_income.real_mxn;
    EXCEPTION WHEN numeric_value_out_of_range THEN
      _detail_sum := NULL; _income_overflow := true; _overflows := _overflows + 1;
    END;
    _detail_data := jsonb_set(_detail_data,ARRAY[_line_name],coalesce(to_jsonb(_detail_sum),'null'::jsonb));
  END LOOP;
  IF _income_overflow THEN _income_total := NULL; END IF;
  _income_incomplete := _nc_no_base > 0 OR _nc_no_value > 0
    OR _invoice_no_value > 0 OR _proportional > 0 OR _overflows > 0;
  -- Insurance coverage is isolated per policy. Existing supplier cost,
  -- credit-note, debt and detail CTEs below keep their original arithmetic.
  _cov_usd := _tc_usd; _cov_eur := _tc_eur; _cov_org := _org;
  FOR _cov_policy IN SELECT s.* FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      AND s.proveedor_factura_id IS NOT NULL
    ORDER BY s.id
  LOOP
  -- The reader and existing write trigger use this identical decision block.
  -- B*S/A remains a rational until comparison. No quotient establishes
  -- membership or complete coverage; accounting factors remain unchanged.
  _cov_state := 'sin_atribucion'; _cov_base_mxn := NULL;
  _cov_c := NULL; _cov_n := NULL; _cov_tc := NULL; _cov_full := false;
  <<exact_coverage>>
  BEGIN
    SELECT pf.* INTO _cov_invoice FROM public.proveedor_facturas pf
      WHERE pf.id = _cov_policy.proveedor_factura_id
        AND pf.organization_id = _cov_org
        AND pf.deleted_at IS NULL AND pf.estado::text NOT IN ('Borrador','Cancelada');
    IF NOT FOUND THEN EXIT exact_coverage; END IF;
    IF _cov_invoice.subtotal IS NULL
      OR _cov_invoice.subtotal::text IN ('NaN','Infinity','-Infinity') THEN
      EXIT exact_coverage;
    END IF;
    IF _cov_invoice.subtotal < 0 THEN EXIT exact_coverage; END IF;
    _cov_p := _cov_policy.prima;
    IF _cov_p IS NULL OR _cov_p::text IN ('NaN','Infinity','-Infinity') THEN
      _cov_state := 'sin_valoracion'; EXIT exact_coverage;
    END IF;
    IF _cov_p < 0 THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    -- Validate BEFORE arithmetic. PostgreSQL numeric multiplication can silently
    -- round at scale 16383; unsupported intermediate scale is unknown/rejected,
    -- never epsilon or a rounded product. Integer-digit overflow is caught below.
    SELECT coalesce(bool_or(pfc.monto::text IN ('NaN','Infinity','-Infinity')
             OR coalesce(nullif(pfc.cantidad,0),1)::text IN ('NaN','Infinity','-Infinity')
             OR scale(pfc.monto)+scale(coalesce(nullif(pfc.cantidad,0),1)) > 16383),false),
           coalesce(bool_or(coalesce(nullif(pfc.cantidad,0),1) < 0),false)
      INTO _cov_bad, _cov_negative
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor'
        AND (pfc.monto > 0 OR pfc.monto::text IN ('NaN','Infinity','-Infinity'));
    IF _cov_bad THEN _cov_state := 'sin_valoracion'; EXIT exact_coverage; END IF;
    IF _cov_negative THEN _cov_state := 'asignacion_indeterminada'; EXIT exact_coverage; END IF;
    SELECT coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1)),0),
           coalesce(sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FILTER (WHERE cc.embarque_id = _cov_policy.embarque_id),0)
      INTO _cov_a, _cov_s
      FROM public.proveedor_facturas_conceptos pfc
      JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
      WHERE pfc.proveedor_factura_id = _cov_invoice.id
        AND cc.deleted_at IS NULL AND cc.organization_id = _cov_org
        AND cc.origen <> 'ajuste_factura_proveedor' AND pfc.monto > 0;
    IF _cov_a > 0 AND _cov_s > 0 THEN
      -- Cancel identities symbolically before any potentially large product.
      IF _cov_invoice.subtotal >= _cov_a THEN _cov_c := _cov_s;
      ELSIF _cov_s = _cov_a THEN _cov_c := _cov_invoice.subtotal;
      ELSE
        IF scale(_cov_invoice.subtotal)+scale(_cov_s) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_n := _cov_invoice.subtotal * _cov_s;
      END IF;
    ELSIF _cov_a = 0 AND _cov_invoice.embarque_id = _cov_policy.embarque_id THEN
      _cov_c := _cov_invoice.subtotal;
    ELSE EXIT exact_coverage;
    END IF;
    IF _cov_invoice.moneda::text = _cov_policy.moneda::text THEN
      IF _cov_c IS NOT NULL THEN _cov_full := _cov_c >= _cov_p;
      ELSE
        IF scale(_cov_p)+scale(_cov_a) > 16383 THEN
          _cov_state := 'sin_valoracion'; EXIT exact_coverage;
        END IF;
        _cov_full := _cov_n >= _cov_p * _cov_a;
      END IF;
      _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
      -- Nominal eligibility needs no FX. Keep the existing separate diagnostic
      -- that a nominally complete link can still have unvalued accounting cost.
      BEGIN
        SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
          _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
          CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
        IF _cov_invoice.moneda::text = 'MXN' OR (_cov_tc > 1
          AND _cov_tc::text NOT IN ('NaN','Infinity','-Infinity')) THEN
          _cov_base_mxn := public.a_mxn(coalesce(_cov_c,
            _cov_invoice.subtotal * (_cov_s / nullif(_cov_a,0))),
            _cov_invoice.moneda::text,_cov_tc,_cov_tc);
          IF _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN _cov_base_mxn := NULL; END IF;
        END IF;
      EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN _cov_base_mxn := NULL;
      END;
      EXIT exact_coverage;
    END IF;
    _cov_state := 'sin_valoracion';
    _cov_fx := CASE WHEN _cov_policy.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END;
    IF _cov_policy.moneda::text <> 'MXN' AND (_cov_fx IS NULL
      OR _cov_fx::text IN ('NaN','Infinity','-Infinity') OR _cov_fx <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_policy.moneda::text <> 'MXN' AND scale(_cov_p)+scale(_cov_fx) > 16383 THEN EXIT exact_coverage; END IF;
    _cov_r := public.a_mxn(_cov_p,_cov_policy.moneda::text,nullif(_cov_usd,0),nullif(_cov_eur,0));
    IF _cov_r IS NULL OR _cov_r::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
    -- Premium is stored numeric(14,2); a_mxn foreign output is on the 4-place
    -- grid. Check the precondition rather than silently rely on future schema.
    IF _cov_r <> round(_cov_r,4) THEN EXIT exact_coverage; END IF;
    SELECT t.tc INTO _cov_tc FROM public.tc_para_documento(
      _cov_invoice.fecha_emision,_cov_invoice.moneda::text,_cov_invoice.tipo_cambio_usd,
      CASE WHEN _cov_invoice.moneda::text = 'EUR' THEN _cov_eur ELSE _cov_usd END) t;
    IF _cov_invoice.moneda::text <> 'MXN' AND (_cov_tc IS NULL
      OR _cov_tc::text IN ('NaN','Infinity','-Infinity') OR _cov_tc <= 1) THEN EXIT exact_coverage; END IF;
    IF _cov_c IS NOT NULL THEN
      IF _cov_invoice.moneda::text <> 'MXN' AND scale(_cov_c)+scale(_cov_tc) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_base_mxn := public.a_mxn(_cov_c,_cov_invoice.moneda::text,_cov_tc,_cov_tc);
      IF _cov_base_mxn IS NULL OR _cov_base_mxn::text IN ('NaN','Infinity','-Infinity') THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_base_mxn >= _cov_r;
    ELSIF _cov_invoice.moneda::text = 'MXN' THEN
      IF scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      _cov_full := _cov_n >= _cov_r * _cov_a;
      -- This private value is only checked for NULL; no amount is exposed.
      _cov_base_mxn := _cov_invoice.subtotal * (_cov_s / _cov_a);
    ELSIF _cov_invoice.moneda::text IN ('USD','EUR') THEN
      IF scale(_cov_n)+scale(_cov_tc) > 16383
        OR scale(_cov_r)+scale(_cov_a) > 16383 THEN EXIT exact_coverage; END IF;
      -- EXACT inverse of existing round(nonnegative MXN,4), half away from 0.
      -- 20000 is twice the currency grid; it is not a new monetary tolerance.
      _cov_full := _cov_r <= 0 OR 20000 * _cov_n * _cov_tc >= (20000 * _cov_r - 1) * _cov_a;
      _cov_base_mxn := public.a_mxn(_cov_invoice.subtotal * (_cov_s / _cov_a),
        _cov_invoice.moneda::text,_cov_tc,_cov_tc);
    ELSE EXIT exact_coverage;
    END IF;
    _cov_state := CASE WHEN _cov_full THEN 'completa' ELSE 'insuficiente' END;
  EXCEPTION WHEN numeric_value_out_of_range OR division_by_zero THEN
    -- One unrepresentable coverage may not abort all other P&L documents.
    -- The existing writer turns this same unknown state into its coverage error.
    _cov_state := 'sin_valoracion'; _cov_base_mxn := NULL;
  END exact_coverage;
    _cov_data := _cov_data || jsonb_build_array(jsonb_build_object(
      'estado',_cov_state,'base_mxn',_cov_base_mxn));
  END LOOP;
  WITH
  -- P1 (v13.823.274): el presupuesto usa EXCLUSIVAMENTE el T/C congelado del
  -- embarque (misma base que la pestaña Costos). Antes se derivaba del DOF de
  -- ETA/ETD, por lo que el presupuesto cambiaba al mover la ETA.
  cv AS (
    SELECT lower(trim(coalesce(descripcion,'(sin concepto)'))) AS concepto,
           moneda::text AS moneda, coalesce(total,0)::numeric AS monto,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_venta
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  cc AS (
    SELECT lower(trim(coalesce(concepto,'(sin concepto)'))) AS concepto,
           moneda::text AS moneda, coalesce(monto,0)::numeric AS monto,
           proveedor_id, coalesce(proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.conceptos_costo
    WHERE embarque_id = _embarque_id AND deleted_at IS NULL
  ),
  seg AS (
    SELECT 'seguro de carga'::text AS concepto, moneda::text AS moneda,
           coalesce(prima,0)::numeric AS monto,
           NULL::uuid AS proveedor_id, aseguradora AS proveedor_nombre,
           CASE WHEN UPPER(moneda::text) = 'EUR' THEN NULLIF(_tc_eur,0) ELSE NULLIF(_tc_usd,0) END AS tc_doc
    FROM public.seguros_embarque s
    WHERE s.embarque_id = _embarque_id AND s.deleted_at IS NULL
      -- An existing link is never replaced with a guessed premium/residual.
      -- Its current coverage is diagnosed below from the same canonical pf.
      AND s.proveedor_factura_id IS NULL
  ),
  -- C29 (v13.823.381): una factura fusionada puede cubrir VARIOS embarques
  -- (`factura_embarques` + `conceptos_factura.embarque_id`). Antes se filtraba
  -- por `facturas.embarque_id`, así que el total completo caía en el embarque
  -- del header y los demás quedaban en cero.
  --
  -- Regla de atribución (sólo lectura; no cambia importes guardados):
  --   * Si la factura tiene líneas etiquetadas con embarque, el factor de este
  --     embarque = (líneas de este embarque) / (líneas etiquetadas). La suma de
  --     los factores de todos los embarques es 1, así que el total no se
  --     duplica ni se infla entre P&L.
  --   * Si NO tiene líneas etiquetadas (facturas legacy), se usa el embarque
  --     del header con factor 1 (comportamiento anterior).
  -- Los importes de nivel factura (nota de crédito y saldo) se reparten con el
  -- MISMO factor: es una asignación proporcional explícita a los importes de
  -- las líneas, no un dato fiscal nuevo.
  f_neto AS (
    SELECT * FROM jsonb_to_recordset(_net_data) AS x(id uuid,moneda text,estado text,
      tc_doc numeric,monto numeric,monto_mxn numeric)
  ),
  -- Audit 124/130: allocations and fiscal lines are two representations of
  -- the same expense. Allocations define membership; the header is a fallback
  -- only when there are no active, non-budget-adjustment allocations.
  pf_cand AS (
    SELECT pf.id, pf.proveedor_id, coalesce(pf.proveedor_nombre,'(sin proveedor)') AS proveedor_nombre,
           pf.embarque_id, pf.total, pf.subtotal::numeric AS base_gravable,
           pf.moneda::text AS moneda, pf.estado::text AS estado,
           (SELECT t.tc FROM public.tc_para_documento(pf.fecha_emision, pf.moneda::text,
             pf.tipo_cambio_usd, CASE WHEN pf.moneda::text = 'EUR' THEN _tc_eur ELSE _tc_usd END) t) AS tc_doc
    FROM public.proveedor_facturas pf
    WHERE pf.deleted_at IS NULL AND pf.organization_id = _org
      AND pf.estado::text NOT IN ('Borrador','Cancelada')
      AND (pf.embarque_id = _embarque_id OR EXISTS (
        SELECT 1 FROM public.proveedor_facturas_conceptos pfc
        JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
        WHERE pfc.proveedor_factura_id = pf.id AND cc.embarque_id = _embarque_id
          AND cc.deleted_at IS NULL AND cc.origen <> 'ajuste_factura_proveedor'))
  ),
  pf_asignaciones AS (
    SELECT pfc.proveedor_factura_id AS factura_id, cc.embarque_id,
           lower(trim(coalesce(nullif(pfc.descripcion,''),cc.concepto,'(sin concepto)'))) AS concepto,
           pfc.monto * coalesce(nullif(pfc.cantidad,0),1) AS monto,
           coalesce(nullif(pfc.cantidad,0),1) AS cantidad_efectiva
    FROM public.proveedor_facturas_conceptos pfc
    JOIN pf_cand pf ON pf.id = pfc.proveedor_factura_id
    JOIN public.conceptos_costo cc ON cc.id = pfc.concepto_costo_id
    WHERE cc.deleted_at IS NULL AND cc.organization_id = _org
      AND cc.origen <> 'ajuste_factura_proveedor'
      AND pfc.monto > 0
  ),
  pf_reparto AS (
    SELECT pf.*,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id),0) AS asignado,
           coalesce((SELECT sum(a.monto) FROM pf_asignaciones a WHERE a.factura_id = pf.id
             AND a.embarque_id = _embarque_id),0) AS asignado_embarque
    FROM pf_cand pf
  ),
  -- Partial allocation is not permission to expand it. Unassigned residue
  -- remains unassigned, even with an inbox/header origin, and qualifies profit.
  -- A fiscal edit can reduce the invoice below its preserved allocations. Cap
  -- that provisional split proportionally so cost/credit/debt never exceed the
  -- document, without mutating links or treating the distribution as complete.
  pf AS (
    SELECT p.*, CASE WHEN asignado > 0 THEN asignado_embarque / greatest(base_gravable,asignado)
                    WHEN embarque_id = _embarque_id THEN 1::numeric ELSE 0::numeric END AS factor
    FROM pf_reparto p
    WHERE asignado_embarque > 0 OR (asignado = 0 AND embarque_id = _embarque_id)
  ),
  -- Coverage decisions are exact and guarded above, independent of rounded
  -- accounting factors. Aggregate diagnostics retain their existing contract.
  seg_cobertura AS (
    SELECT * FROM jsonb_to_recordset(_cov_data) AS x(estado text,base_mxn numeric)
  ),
  pnc AS (
    -- Expense base is explicit, not gross credit / a guessed tax rate.
    -- Legacy credits without base remain unvalued and qualify the result.
    SELECT n.proveedor_factura_id,
           public.monto_pago_en_moneda_factura(n.subtotal, n.moneda::text, n.tipo_cambio, pf.moneda)
             * pf.factor AS base,
           CASE WHEN n.moneda::text = 'MXN' THEN n.subtotal
                WHEN n.tipo_cambio_mxn > 0 THEN n.subtotal * n.tipo_cambio_mxn END * pf.factor AS base_mxn,
           pf.moneda
    FROM public.proveedor_notas_credito n JOIN pf ON pf.id = n.proveedor_factura_id
    WHERE n.deleted_at IS NULL AND n.estado::text = 'Aplicada'
  ),
  pf_neto AS (
    SELECT pf.id, pf.proveedor_id, pf.proveedor_nombre, pf.moneda, pf.estado, pf.tc_doc,
           pf.base_gravable * pf.factor
             - coalesce((SELECT sum(base) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto,
           public.a_mxn(pf.base_gravable * pf.factor, pf.moneda, pf.tc_doc, pf.tc_doc)
             - coalesce((SELECT sum(base_mxn) FROM pnc WHERE proveedor_factura_id = pf.id),0) AS monto_mxn
    FROM pf
  ),
  pf_saldo AS (
    SELECT pf.id, pf.moneda, pf.estado, pf.tc_doc,
           GREATEST(pf.total
             - coalesce((SELECT sum(public.monto_pago_en_moneda_factura(n.monto, n.moneda::text, n.tipo_cambio, pf.moneda))
                 FROM public.proveedor_notas_credito n WHERE n.proveedor_factura_id = pf.id
                   AND n.deleted_at IS NULL AND n.estado::text = 'Aplicada'),0)
             - coalesce((SELECT sum(pp.monto_en_moneda_factura) FROM public.pagos_proveedor pp
                 WHERE pp.proveedor_factura_id = pf.id AND pp.deleted_at IS NULL),0), 0) * pf.factor AS saldo
    FROM pf
  ),
  pf_detalle AS (
    -- Allocated lines replace fiscal lines, and never include budget adjustments.
    -- Apply the same cap as the headline; partial allocations are not expanded.
    SELECT pf.id, a.concepto, pf.moneda, pf.tc_doc,
           a.monto * pf.base_gravable / greatest(pf.base_gravable,pf.asignado) AS monto
    FROM pf JOIN pf_asignaciones a ON a.factura_id = pf.id
    WHERE a.embarque_id = _embarque_id
    UNION ALL
    -- Fiscal monto is a unit amount: quantity is applied exactly once.
    SELECT pf.id, lower(trim(coalesce(nullif(pfc.descripcion,''),'(sin concepto)'))),
           pf.moneda, pf.tc_doc, pfc.monto * coalesce(nullif(pfc.cantidad,0),1)
    FROM pf JOIN public.proveedor_facturas_conceptos pfc ON pfc.proveedor_factura_id = pf.id
    WHERE pf.asignado = 0 AND pfc.concepto_costo_id IS NULL
    UNION ALL
    -- Reconcile missing/partial fiscal detail explicitly to the document base.
    SELECT pf.id, '(factura completa / base sin detalle)'::text, pf.moneda, pf.tc_doc,
           pf.base_gravable - coalesce((SELECT sum(pfc.monto * coalesce(nullif(pfc.cantidad,0),1))
             FROM public.proveedor_facturas_conceptos pfc
             WHERE pfc.proveedor_factura_id = pf.id AND pfc.concepto_costo_id IS NULL),0)
    FROM pf WHERE pf.asignado = 0
  ),
  -- Audit 129: a premium or an unrelated invoice cannot document an active
  -- operational concept. Only its explicit positive effective allocation to a
  -- current canonical supplier invoice establishes documentary presence.
  -- This does not compare the invoiced amount with the budget or alter 124/130.
  cc_documentacion AS (
    SELECT EXISTS (
      SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN pf ON pf.id = pfc.proveedor_factura_id
      WHERE pfc.concepto_costo_id = c.id AND pfc.monto > 0
        AND pfc.monto * coalesce(nullif(pfc.cantidad,0),1) > 0
    ) AS documentado
    FROM public.conceptos_costo c
    WHERE c.embarque_id = _embarque_id AND c.organization_id = _org
      AND c.deleted_at IS NULL AND c.origen <> 'ajuste_factura_proveedor'
  ),
  estado_costos AS (
    SELECT CASE WHEN (NOT EXISTS (SELECT 1 FROM pf) AND NOT EXISTS (SELECT 1 FROM seg))
      OR EXISTS (SELECT 1 FROM cc_documentacion WHERE NOT documentado)
      OR EXISTS (SELECT 1 FROM pnc WHERE base IS NULL OR base_mxn IS NULL)
      OR EXISTS (SELECT 1 FROM pf WHERE asignado > 0 AND abs(base_gravable - asignado) > 0.01)
      OR EXISTS (SELECT 1 FROM pf WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      OR EXISTS (SELECT 1 FROM seg_cobertura WHERE estado <> 'completa' OR base_mxn IS NULL)
      THEN 'incompleto' ELSE 'completo' END AS estado
  ),
  totales AS (
    SELECT
      _income_total AS venta_real_mxn,
      (SELECT coalesce(sum(monto_mxn),0) FROM pf_neto)
        + (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM seg) AS costo_real_mxn
  )
  SELECT jsonb_build_object(
    'embarque_id', _embarque_id,
    'tipo_cambio_usd', _tc_usd,
    'tipo_cambio_eur', _tc_eur,
    'estado_costos', (SELECT estado FROM estado_costos),
    'estado_ingresos', CASE WHEN _income_incomplete THEN 'incompleto' ELSE 'completo' END,
    'ingresos_documentacion', jsonb_build_object(
      'evaluada',true,'facturas',_invoice_count,'notas_credito_activas',_active_nc,
      'notas_credito_sin_base',_nc_no_base,'notas_credito_sin_valoracion',_nc_no_value,
      'facturas_sin_valoracion',_invoice_no_value,'repartos_provisionales',_proportional,
      'desbordamientos',_overflows
    ),
    -- Aggregate presence only; no guessed links, budget equality or identities.
    'costos_documentacion', jsonb_build_object(
      'evaluada', true,
      'conceptos', (SELECT count(*) FROM cc_documentacion),
      'documentados', (SELECT count(*) FROM cc_documentacion WHERE documentado),
      'sin_documentar', (SELECT count(*) FROM cc_documentacion WHERE NOT documentado)
    ),
    -- Additive aggregate only: no new invoice/policy identities or candidates.
    'seguros_cobertura', jsonb_build_object(
      'evaluada', true,
      'vinculados', (SELECT count(*) FROM seg_cobertura),
      'completos', (SELECT count(*) FROM seg_cobertura WHERE estado = 'completa'),
      'inconsistentes', (SELECT count(*) FROM seg_cobertura WHERE estado <> 'completa'),
      'sin_atribucion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_atribucion'),
      'asignacion_indeterminada', (SELECT count(*) FROM seg_cobertura WHERE estado = 'asignacion_indeterminada'),
      'sin_valoracion', (SELECT count(*) FROM seg_cobertura WHERE estado = 'sin_valoracion'),
      'insuficientes', (SELECT count(*) FROM seg_cobertura WHERE estado = 'insuficiente')
    ),
    'notas_credito_sin_base', (SELECT count(*) FROM pnc WHERE base IS NULL OR base_mxn IS NULL),
    'costo_sin_asignar_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(base_gravable-asignado,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'facturas_sobreasignadas', (SELECT count(*) FROM pf WHERE asignado > base_gravable + 0.01),
    'costo_sobreasignado_mxn', (SELECT coalesce(sum(public.a_mxn(greatest(asignado-base_gravable,0), moneda,tc_doc,tc_doc)),0) FROM pf WHERE asignado > 0),
    'tc_por_documento', true,
    'excluidos_sin_tc', (
      (SELECT count(*) FROM cv WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM cc WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM f_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
      + (SELECT count(*) FROM pf_neto WHERE moneda <> 'MXN' AND tc_doc IS NULL)
    ),
    'venta', jsonb_build_object(
      'presupuestada_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cv),
      'real_mxn', t.venta_real_mxn,
      'pdte_cobro_mxn', _pending_total
    ),
    'costo', jsonb_build_object(
      'presupuestado_mxn', (SELECT coalesce(sum(public.a_mxn(monto, moneda, tc_doc, tc_doc)),0) FROM cc),
      'real_mxn', t.costo_real_mxn,
      'pdte_pago_mxn', (SELECT coalesce(sum(public.a_mxn(saldo, moneda, tc_doc, tc_doc)),0)
                         FROM pf_saldo)
    ),
    'utilidad_mxn', NULL,
    'por_concepto', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY x.real_mxn DESC NULLS LAST, x.presupuestada_mxn DESC), '[]'::jsonb) FROM (
        SELECT concepto,
               coalesce(sum(presup),0) AS presupuestada_mxn,
               CASE WHEN count(*) FILTER (WHERE real IS NULL)>0 THEN NULL
                 ELSE coalesce(sum(real),0) END AS real_mxn
        FROM (
          SELECT concepto,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cv
          UNION ALL
          SELECT d.key, 0::numeric, (d.value #>> '{}')::numeric
          FROM jsonb_each(_detail_data) d
        ) u GROUP BY concepto
      ) x
    ),
    'por_concepto_costo', (
      SELECT coalesce(jsonb_agg(row_to_json(x) ORDER BY (x.presupuestado_mxn + x.real_mxn) DESC), '[]'::jsonb) FROM (
        SELECT concepto,
               coalesce(sum(presup),0) AS presupuestado_mxn,
               coalesce(sum(real),0) AS real_mxn
        FROM (
          SELECT concepto,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup,
                 0::numeric AS real FROM cc
          UNION ALL
          SELECT concepto, 0::numeric, public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM pf_detalle WHERE monto <> 0
          UNION ALL
          SELECT '(nota de crédito proveedor)'::text, 0::numeric,
                 -pnc.base_mxn
          FROM pnc JOIN pf ON pf.id = pnc.proveedor_factura_id
          UNION ALL
          SELECT concepto, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc)
          FROM seg
        ) u GROUP BY concepto
      ) x
    ),
    'por_proveedor', (
      SELECT coalesce(jsonb_agg(row_to_json(x)), '[]'::jsonb) FROM (
        SELECT u.proveedor_id, coalesce(max(p.nombre), max(u.proveedor_nombre)) AS proveedor_nombre,
               coalesce(sum(presup_mxn),0) AS presupuestado_mxn,
               coalesce(sum(real_mxn),0) AS real_mxn,
               coalesce(sum(facturas_count),0) AS facturas_count
        FROM (
          SELECT proveedor_id, proveedor_nombre,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc) AS presup_mxn,
                 0::numeric AS real_mxn, 0 AS facturas_count, false AS es_seguro FROM cc
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 monto_mxn, 1, false FROM pf_neto
          UNION ALL SELECT proveedor_id, proveedor_nombre, 0::numeric,
                 public.a_mxn(monto, moneda, tc_doc, tc_doc), 1, true FROM seg
        ) u LEFT JOIN public.proveedores p
          ON p.id = u.proveedor_id AND p.organization_id = _org AND p.deleted_at IS NULL
        GROUP BY u.proveedor_id, CASE WHEN u.proveedor_id IS NULL THEN u.proveedor_nombre END, u.es_seguro
      ) x
    )
  ) INTO _base FROM totales t;
  BEGIN
    IF NOT _income_incomplete AND _base->>'estado_costos' = 'completo' THEN
      _net := round((_base#>>'{venta,real_mxn}')::numeric - (_base#>>'{costo,real_mxn}')::numeric,2);
      _base := _base || jsonb_build_object('utilidad_mxn',_net,'margen_real_pct',
        CASE WHEN (_base#>>'{venta,real_mxn}')::numeric > 0
          THEN _net / (_base#>>'{venta,real_mxn}')::numeric * 100 ELSE NULL END);
    ELSE
      _base := _base || jsonb_build_object('margen_real_pct',NULL);
    END IF;
  EXCEPTION WHEN numeric_value_out_of_range THEN
    _base := _base || jsonb_build_object('utilidad_mxn',NULL,'margen_real_pct',NULL,
      'estado_ingresos','incompleto');
    _base := jsonb_set(_base,'{ingresos_documentacion,desbordamientos}',to_jsonb(_overflows+1));
  END;
  RETURN _base;
END;
$function$;

REVOKE ALL ON FUNCTION public.pnl_financiero_embarque(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pnl_financiero_embarque(uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.revalidar_tarifa_cotizacion(p_cotizacion_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cot             public.cotizaciones%ROWTYPE;
  v_caller_org      UUID := current_user_org_id();
  v_is_super        BOOLEAN := has_role(auth.uid(),'super_admin'::app_role);
  v_umbral_pct      NUMERIC;
  v_bloquea_vencida BOOLEAN;
  v_tarifa_vigente  BOOLEAN := FALSE;
  v_fecha_operativa DATE;
  v_fecha_carga     DATE;
  v_cambios         JSONB := '[]'::jsonb;
  v_max_delta_pct   NUMERIC := 0;
  v_severidad       TEXT;
  v_costo           RECORD;
  v_monto_actual    NUMERIC;
  v_delta_abs       NUMERIC;
  v_delta_pct       NUMERIC;
  v_reaprob_vigente BOOLEAN := FALSE;
  v_snapshot        JSONB;
  v_filas_snapshot  JSONB := '[]'::jsonb;
  v_snapshot_aprob  JSONB;
BEGIN
  SELECT * INTO v_cot FROM public.cotizaciones WHERE id=p_cotizacion_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Cotización no encontrada' USING ERRCODE='P0002'; END IF;
  -- v13.823.355 (YAGNI r2 · P1): una cotización eliminada no se revalida ni por
  -- RPC directa; antes seguía leyendo tarifas y devolviendo severidad.
  IF v_cot.deleted_at IS NOT NULL THEN
    RAISE EXCEPTION 'LC_COTIZACION_ELIMINADA: la cotización está eliminada' USING ERRCODE='P0001';
  END IF;
  IF auth.uid() IS NOT NULL AND (
    NOT public.rls_tenant_scope_ok(v_cot.organization_id)
    OR v_cot.organization_id IS DISTINCT FROM public.org_scope()
    OR NOT (
      public.puede_ver_costos_cotizacion(auth.uid())
      OR public.puede_ver_costos_cotizacion_propia(p_cotizacion_id, auth.uid())
    )
  ) THEN
    RAISE EXCEPTION 'No autorizado' USING ERRCODE='42501'; END IF;
  SELECT COALESCE((valor#>>'{}')::numeric,5) INTO v_umbral_pct
    FROM public.configuracion
    WHERE organization_id=v_cot.organization_id AND categoria='operaciones' AND clave='tarifa_revalidacion_umbral_pct';
  v_umbral_pct := COALESCE(v_umbral_pct,5);
  SELECT COALESCE((valor#>>'{}')::boolean,TRUE) INTO v_bloquea_vencida
    FROM public.configuracion
    WHERE organization_id=v_cot.organization_id AND categoria='operaciones' AND clave='tarifa_revalidacion_bloquea_si_vencida';
  v_bloquea_vencida := COALESCE(v_bloquea_vencida,TRUE);
  IF v_cot.tarifa_id IS NULL THEN
    RETURN jsonb_build_object(
      'tarifa_vigente',TRUE,'agente_sin_cupo',FALSE,'severidad','sin_cambios',
      'cambios','[]'::jsonb,'umbral_pct',v_umbral_pct,'max_delta_pct',0,
      'estado_revalidacion',v_cot.estado_revalidacion,'reaprobacion_vigente',FALSE,
      'motivo','sin_tarifa_vinculada');
  END IF;
  SELECT solicitud.fecha_tentativa_carga INTO v_fecha_carga
  FROM public.crm_solicitudes_pricing solicitud
  WHERE solicitud.id=v_cot.pricing_solicitud_id AND solicitud.organization_id=v_cot.organization_id
    AND solicitud.deleted_at IS NULL;
  v_fecha_operativa := greatest(public.fecha_negocio_mx(), v_fecha_carga);
  SELECT EXISTS (
    SELECT 1 FROM public.costeo_tarifas t
    JOIN public.costeo_agentes a ON a.id=t.agente_id AND a.organization_id=t.organization_id AND a.activo
    WHERE t.id=v_cot.tarifa_id AND t.organization_id=v_cot.organization_id AND t.modo=v_cot.modo::text
      AND t.estado='vigente' AND t.estado_aprobacion='vigente'
      AND (t.vigente_desde IS NULL OR t.vigente_desde<=v_fecha_operativa)
      AND (t.vigente_hasta IS NULL OR t.vigente_hasta>=v_fecha_operativa)
  ) INTO v_tarifa_vigente;
  FOR v_costo IN
    SELECT cc.concepto, cc.moneda, cc.costo_unitario AS monto_anterior,
           cc.id, cc.cantidad, cc.costeo_tarifa_id, cc.costeo_tarifa_recargo_id
    FROM public.cotizacion_costos cc
    WHERE cc.cotizacion_id=v_cot.id AND cc.organization_id=v_cot.organization_id AND cc.deleted_at IS NULL
      AND (cc.costeo_tarifa_recargo_id IS NOT NULL OR cc.costeo_tarifa_id IS NOT NULL)
    ORDER BY cc.id
  LOOP
    IF v_costo.costeo_tarifa_recargo_id IS NOT NULL THEN
      SELECT monto INTO v_monto_actual FROM public.costeo_tarifa_recargos
       WHERE id=v_costo.costeo_tarifa_recargo_id AND organization_id=v_cot.organization_id;
    ELSE
      v_monto_actual := public._flete_unitario_revalidacion(
        v_costo.costeo_tarifa_id, v_cot.organization_id, v_cot.peso_kg, v_cot.volumen_m3, v_costo.cantidad);
    END IF;
    v_filas_snapshot := v_filas_snapshot || jsonb_build_object(
      'cotizacion_costo_id', v_costo.id, 'tarifa_id', v_costo.costeo_tarifa_id,
      'recargo_id', v_costo.costeo_tarifa_recargo_id, 'cantidad', v_costo.cantidad,
      'moneda', v_costo.moneda, 'monto_actual', v_monto_actual);
    IF v_monto_actual IS NULL THEN
      v_cambios := v_cambios || jsonb_build_object(
        'concepto',v_costo.concepto,'moneda',v_costo.moneda,
        'monto_anterior',v_costo.monto_anterior,'monto_actual',NULL,
        'delta_abs',NULL,'delta_pct',NULL,'motivo','eliminado');
      v_max_delta_pct := 100;
      CONTINUE;
    END IF;
    v_delta_abs := v_monto_actual - v_costo.monto_anterior;
    v_delta_pct := CASE WHEN v_costo.monto_anterior=0
                     THEN CASE WHEN v_delta_abs=0 THEN 0 ELSE 100 END
                     ELSE ROUND(ABS(v_delta_abs)/v_costo.monto_anterior*100,2) END;
    IF ABS(v_delta_abs) > 0.001 THEN
      v_cambios := v_cambios || jsonb_build_object(
        'concepto',v_costo.concepto,'moneda',v_costo.moneda,
        'monto_anterior',v_costo.monto_anterior,'monto_actual',v_monto_actual,
        'delta_abs',v_delta_abs,'delta_pct',v_delta_pct);
      IF v_delta_pct > v_max_delta_pct THEN v_max_delta_pct := v_delta_pct; END IF;
    END IF;
  END LOOP;

  -- Huella económica canónica: identifica cada costo fuente y su importe
  -- vigente. A diferencia del máximo porcentual, detecta cualquier cambio de
  -- composición o importe aunque el porcentaje agregado coincida.
  v_snapshot := jsonb_build_object('tarifa_vigente', v_tarifa_vigente, 'filas', v_filas_snapshot);
  IF NOT v_tarifa_vigente AND v_bloquea_vencida THEN v_severidad := 'bloqueante';
  ELSIF jsonb_array_length(v_cambios)=0 AND v_tarifa_vigente THEN v_severidad := 'sin_cambios';
  ELSIF v_max_delta_pct > v_umbral_pct THEN v_severidad := 'bloqueante';
  ELSE v_severidad := 'informativa';
  END IF;

  -- R201-COT-02: la re-aprobación de ventas consume el bloqueo, pero SÓLO si
  -- corresponde al mismo delta que ventas autorizó.
  IF v_severidad = 'bloqueante' AND v_cot.estado_revalidacion = 'reaprobada' THEN
    v_snapshot_aprob := v_cot.revalidacion_delta_jsonb->'snapshot_economico';
    IF v_snapshot_aprob IS NOT NULL AND v_snapshot_aprob = v_snapshot THEN
      v_severidad := 'informativa';
      v_reaprob_vigente := TRUE;
    END IF;
  END IF;

  RETURN jsonb_build_object(
    'tarifa_vigente',v_tarifa_vigente,'agente_sin_cupo',FALSE,'severidad',v_severidad,
    'cambios',v_cambios,'umbral_pct',v_umbral_pct,'max_delta_pct',v_max_delta_pct,
    'estado_revalidacion',v_cot.estado_revalidacion,
    'reaprobacion_vigente',v_reaprob_vigente,
    'snapshot_economico',v_snapshot,
    'motivo',CASE WHEN v_reaprob_vigente THEN 'reaprobada_por_ventas' ELSE NULL END,
    'tarifa_id_vigente',CASE WHEN v_tarifa_vigente THEN v_cot.tarifa_id ELSE NULL END);
END;
$function$;

REVOKE ALL ON FUNCTION public.revalidar_tarifa_cotizacion(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.revalidar_tarifa_cotizacion(uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.operaciones_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  result jsonb;
  v_hoy date := public.fecha_negocio_mx();
  v_dias_libres int := 7;
  v_max_contenedores int := 150;
  v_org uuid := public.org_scope();
  v_puede_ver_costos boolean := (auth.uid() IS NULL) OR public.puede_ver_costos_cotizacion(auth.uid());
BEGIN
  IF auth.uid() IS NOT NULL THEN
    IF v_org IS NULL OR NOT public.rls_tenant_scope_ok(v_org) OR NOT (
      public.has_role(auth.uid(), 'super_admin'::public.app_role)
      OR EXISTS (
        SELECT 1 FROM public.organization_members m
        WHERE m.organization_id = v_org AND m.user_id = auth.uid()
          AND m.role::text NOT IN ('cliente', 'agente_carga', 'broker')
      )
    ) THEN
      RAISE EXCEPTION 'No autorizado' USING ERRCODE = '42501';
    END IF;
  END IF;
  WITH base AS (
    SELECT
      e.id, e.expediente, e.cliente_nombre, e.cliente_id,
      e.modo::text AS modo, e.tipo::text AS tipo, e.estado::text AS estado,
      e.etd, e.eta, e.operador, e.fecha_llegada_real, e.created_at,
      e.puerto_origen, e.puerto_destino,
      e.aeropuerto_origen, e.aeropuerto_destino,
      e.ciudad_origen, e.ciudad_destino,
      e.estado::text AS estado_real
    FROM embarques e
    WHERE e.deleted_at IS NULL                -- FIX C5
      AND (e.organization_id = public.org_scope())
  ),
  -- R221: los contenedores se cuentan de embarque_contenedores, NO de embarques.
  -- Conversión a TEU explícita: 40'/45' = 2 TEU, 20' = 1 TEU, sin tipo = 1 TEU.
  teu_por_embarque AS (
    SELECT ec.embarque_id,
           count(*)::int AS contenedores_fisicos,
           sum(CASE
                 WHEN ec.tipo_contenedor ~ '4[05]' THEN 2
                 ELSE 1
               END)::int AS teu
    FROM embarque_contenedores ec
    WHERE ec.deleted_at IS NULL
      AND ec.organization_id = public.org_scope()
    GROUP BY ec.embarque_id
  ),
  profit AS (
    SELECT p.embarque_id, p.venta_usd, p.costo_usd
    FROM profit_por_embarque() p
  ),
  enriched AS (
    SELECT
      b.*,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.venta_usd, 0) ELSE 0 END AS venta_usd,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.costo_usd, 0) ELSE 0 END AS costo_usd,
      CASE WHEN v_puede_ver_costos THEN COALESCE(p.venta_usd, 0) - COALESCE(p.costo_usd, 0) ELSE 0 END AS profit,
      COALESCE(t.teu, 0) AS teu,
      COALESCE(t.contenedores_fisicos, 0) AS contenedores_fisicos,
      COALESCE(NULLIF(b.operador, ''), 'Sin Asignar') AS operador_norm,
      CASE
        WHEN b.estado_real IN ('Arribo','En Aduana') AND b.eta IS NOT NULL THEN
          CASE WHEN (v_hoy - b.eta) > v_dias_libres THEN 'critico'
               ELSE 'en_puerto' END
        WHEN b.estado_real = 'En Tránsito' AND b.eta IS NOT NULL
             AND (b.eta - v_hoy) BETWEEN 0 AND 7 THEN 'por_arribar'
        ELSE 'ok'
      END AS riesgo,
      CASE
        WHEN b.estado_real IN ('Arribo','En Aduana') AND b.eta IS NOT NULL
        THEN GREATEST(v_hoy - b.eta, 0) ELSE 0
      END AS dias_en_puerto,
      -- Ola 4 · N10 (B-033): Borrador ya no cuenta como activo operativo.
      CASE
        WHEN b.estado_real NOT IN ('Borrador','EIR','Por liquidar','Cerrado','Cancelado') THEN true ELSE false
      END AS es_activo,
      -- Mapeo a llaves de UI
      CASE
        WHEN b.estado_real = 'Confirmado' THEN 'Confirmado'
        WHEN b.estado_real = 'En Tránsito' THEN 'En Tránsito'
        WHEN b.estado_real = 'Arribo' THEN 'Llegada'
        WHEN b.estado_real IN ('En Aduana','Entregado') THEN 'En Proceso'
        WHEN b.estado_real IN ('EIR','Por liquidar','Cerrado') THEN 'Cerrado'
        ELSE NULL
      END AS estado_ui,
      -- origen/destino con prioridad Port > Airport > City
      COALESCE(NULLIF(b.puerto_origen, ''), NULLIF(b.aeropuerto_origen, ''), NULLIF(b.ciudad_origen, ''), '') AS origen_txt,
      COALESCE(NULLIF(b.puerto_destino, ''), NULLIF(b.aeropuerto_destino, ''), NULLIF(b.ciudad_destino, ''), '') AS destino_txt
    FROM base b
    LEFT JOIN profit p ON p.embarque_id = b.id
    LEFT JOIN teu_por_embarque t ON t.embarque_id = b.id
  ),
  meses AS (
    SELECT n,
      to_char(date_trunc('month', v_hoy) - (n || ' months')::interval, 'TMMon') AS label,
      (date_trunc('month', v_hoy) - (n || ' months')::interval)::date AS inicio,
      (date_trunc('month', v_hoy) - (n || ' months')::interval + interval '1 month - 1 day')::date AS fin
    FROM generate_series(0, 5) n
  ),
  por_operador AS (
    SELECT
      operador_norm AS nombre,
      count(*) FILTER (WHERE es_activo) AS cargas_activas,
      COALESCE(sum(teu) FILTER (WHERE es_activo), 0) AS contenedores,
      count(*) FILTER (
        WHERE COALESCE(etd, created_at::date) >= date_trunc('month', v_hoy)::date
          AND COALESCE(etd, created_at::date) <= (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date
      ) AS este_mes,
      sum(profit) AS profit,
      count(*) FILTER (WHERE es_activo AND riesgo = 'critico') AS criticos,
      count(*) FILTER (WHERE es_activo AND riesgo = 'en_puerto') AS en_puerto,
      count(*) FILTER (WHERE es_activo AND riesgo = 'por_arribar') AS por_arribar,
      count(*) FILTER (
        WHERE estado_real = 'Arribo' AND eta IS NOT NULL AND (v_hoy - eta) > v_dias_libres
      ) AS demoras,
      count(*) FILTER (WHERE es_activo AND estado_real = 'Confirmado') AS conf,
      count(*) FILTER (WHERE es_activo AND estado_real = 'En Tránsito') AS trans,
      count(*) FILTER (WHERE es_activo AND estado_real = 'Arribo') AS llegada,
      count(*) FILTER (WHERE es_activo AND estado_real IN ('En Aduana','Entregado')) AS proceso,
      count(*) FILTER (WHERE estado_real IN ('EIR','Por liquidar','Cerrado')) AS cerrado
    FROM enriched
    GROUP BY operador_norm
  ),
  riesgos_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object(
          'id', id, 'expediente', expediente, 'cliente_nombre', cliente_nombre,
          'operador', operador_norm, 'estadoReal', estado_real,
          'nivelRiesgo', riesgo, 'eta', eta,
          'diasEnPuerto', dias_en_puerto, 'profit', profit
        )
        ORDER BY CASE riesgo WHEN 'critico' THEN 0 WHEN 'en_puerto' THEN 1 WHEN 'por_arribar' THEN 2 ELSE 3 END
      ) AS cargas
    FROM enriched
    WHERE es_activo AND riesgo != 'ok'
    GROUP BY operador_norm
  ),
  clientes_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object(
          'nombre', cliente_nombre,
          'cantidad', total,
          'desgloseEstados', jsonb_build_object(
            'Confirmado', conf, 'En Tránsito', trans,
            'Llegada', llegada, 'En Proceso', proceso, 'Cerrado', cerrado
          )
        ) ORDER BY total DESC
      ) AS clientes
    FROM (
      SELECT
        operador_norm, cliente_nombre,
        count(*) AS total,
        count(*) FILTER (WHERE estado_real = 'Confirmado') AS conf,
        count(*) FILTER (WHERE estado_real = 'En Tránsito') AS trans,
        count(*) FILTER (WHERE estado_real = 'Arribo') AS llegada,
        count(*) FILTER (WHERE estado_real IN ('En Aduana','Entregado')) AS proceso,
        count(*) FILTER (WHERE estado_real IN ('EIR','Por liquidar','Cerrado')) AS cerrado
      FROM enriched
      WHERE es_activo OR estado_real IN ('EIR','Por liquidar','Cerrado')
      GROUP BY operador_norm, cliente_nombre
    ) sub
    GROUP BY operador_norm
  ),
  historico_por_op AS (
    SELECT operador_norm,
      jsonb_agg(
        jsonb_build_object('mes', label, 'creados', creados, 'llegados', llegados)
        ORDER BY n DESC
      ) AS historico
    FROM (
      SELECT e.operador_norm, m.n, m.label,
        count(*) FILTER (
          WHERE COALESCE(e.etd, e.created_at::date) BETWEEN m.inicio AND m.fin
        ) AS creados,
        count(*) FILTER (
          WHERE COALESCE(
            e.fecha_llegada_real,
            CASE WHEN e.estado_real IN ('Entregado','EIR','Por liquidar','Cerrado') THEN e.eta END
          ) BETWEEN m.inicio AND m.fin
        ) AS llegados
      FROM enriched e CROSS JOIN meses m
      GROUP BY e.operador_norm, m.n, m.label
    ) sub
    GROUP BY operador_norm
  ),
  -- NUEVO: detalle de embarques por (operador, estado_ui), con tope por estado
  embarques_ranked AS (
    SELECT
      operador_norm, estado_ui, id, expediente, cliente_nombre,
      modo, tipo, origen_txt, destino_txt, etd, eta, estado_real,
      dias_en_puerto, fecha_llegada_real,
      CASE WHEN estado_real = 'En Tránsito' AND eta IS NOT NULL THEN (eta - v_hoy) ELSE NULL END AS dias_para_eta,
      ROW_NUMBER() OVER (
        PARTITION BY operador_norm, estado_ui
        ORDER BY
          CASE WHEN estado_ui = 'Cerrado' THEN COALESCE(fecha_llegada_real, eta) END DESC NULLS LAST,
          CASE WHEN estado_ui <> 'Cerrado' THEN eta END ASC NULLS LAST,
          expediente ASC
      ) AS rn,
      COUNT(*) OVER (PARTITION BY operador_norm, estado_ui) AS total_estado
    FROM enriched
    WHERE estado_ui IS NOT NULL
  ),
  embarques_filtrados AS (
    SELECT * FROM embarques_ranked
    WHERE (estado_ui = 'Cerrado' AND rn <= 50) OR (estado_ui <> 'Cerrado' AND rn <= 200)
  ),
  embarques_por_estado AS (
    SELECT
      operador_norm,
      jsonb_object_agg(estado_ui, payload) AS embarques_por_estado
    FROM (
      SELECT
        operador_norm, estado_ui,
        jsonb_build_object(
          'total', max(total_estado),
          'truncated', max(total_estado) > count(*),
          'items', jsonb_agg(
            jsonb_build_object(
              'id', id,
              'expediente', expediente,
              'clienteNombre', cliente_nombre,
              'modo', modo,
              'tipo', tipo,
              'origen', origen_txt,
              'destino', destino_txt,
              'etd', etd,
              'eta', eta,
              'estadoReal', estado_real,
              'diasEnPuerto', dias_en_puerto,
              'diasParaEta', dias_para_eta
            ) ORDER BY rn
          )
        ) AS payload
      FROM embarques_filtrados
      GROUP BY operador_norm, estado_ui
    ) sub
    GROUP BY operador_norm
  ),
  operadores_full AS (
    SELECT
      jsonb_agg(
        jsonb_build_object(
          'nombre', po.nombre,
          'cargasActivas', po.cargas_activas,
          'contenedores', po.contenedores,
          'cargasEsteMes', po.este_mes,
          'profit', po.profit,
          'demoras', po.demoras,
          'criticos', po.criticos,
          'enPuerto', po.en_puerto,
          'porArribar', po.por_arribar,
          'desgloseEstados', jsonb_build_object(
            'Confirmado', po.conf, 'En Tránsito', po.trans,
            'Llegada', po.llegada, 'En Proceso', po.proceso, 'Cerrado', po.cerrado
          ),
          'clientesDesglose', COALESCE(cpo.clientes, '[]'::jsonb),
          'cargasEnRiesgo', COALESCE(rpo.cargas, '[]'::jsonb),
          'historico', COALESCE(hpo.historico, '[]'::jsonb),
          'embarquesPorEstado', COALESCE(epe.embarques_por_estado, '{}'::jsonb)
        ) ORDER BY po.profit DESC
      ) AS val
    FROM por_operador po
    LEFT JOIN clientes_por_op cpo ON cpo.operador_norm = po.nombre
    LEFT JOIN riesgos_por_op rpo ON rpo.operador_norm = po.nombre
    LEFT JOIN historico_por_op hpo ON hpo.operador_norm = po.nombre
    LEFT JOIN embarques_por_estado epe ON epe.operador_norm = po.nombre
  ),
  global AS (
    SELECT jsonb_build_object(
      'totalActivas', count(*) FILTER (WHERE es_activo),
      'totalContenedores', COALESCE(sum(teu) FILTER (WHERE es_activo), 0),
      'totalContenedoresFisicos', COALESCE(sum(contenedores_fisicos) FILTER (WHERE es_activo), 0),
      'totalEsteMes', count(*) FILTER (
        WHERE COALESCE(etd, created_at::date) >= date_trunc('month', v_hoy)::date
          AND COALESCE(etd, created_at::date) <= (date_trunc('month', v_hoy) + interval '1 month - 1 day')::date
      ),
      'totalProfit', COALESCE(sum(profit), 0),
      'totalDemoras', count(*) FILTER (
        WHERE estado_real = 'Arribo' AND eta IS NOT NULL AND (v_hoy - eta) > v_dias_libres
      ),
      'totalCriticos', count(*) FILTER (WHERE es_activo AND riesgo = 'critico'),
      'totalEnPuerto', count(*) FILTER (WHERE es_activo AND riesgo = 'en_puerto'),
      'totalPorArribar', count(*) FILTER (WHERE es_activo AND riesgo = 'por_arribar'),
      'activasHoy', count(*) FILTER (WHERE es_activo),
      'maxContenedores', v_max_contenedores
    ) AS val
    FROM enriched
  ),
  historico_global AS (
    SELECT jsonb_agg(
      jsonb_build_object('mes', label, 'creadas', creadas, 'llegadas', llegadas)
      ORDER BY n DESC
    ) AS val
    FROM (
      SELECT m.n, m.label,
        count(*) FILTER (
          WHERE COALESCE(e.etd, e.created_at::date) BETWEEN m.inicio AND m.fin
        ) AS creadas,
        count(*) FILTER (
          WHERE COALESCE(
            e.fecha_llegada_real,
            CASE WHEN e.estado_real IN ('Entregado','EIR','Por liquidar','Cerrado') THEN e.eta END
          ) BETWEEN m.inicio AND m.fin
        ) AS llegadas
      FROM meses m LEFT JOIN enriched e ON true
      GROUP BY m.n, m.label
    ) sub
  ),
  meses_labels AS (
    SELECT jsonb_agg(label ORDER BY n DESC) AS val FROM meses
  )
  SELECT jsonb_build_object(
    'operadores', COALESCE(operadores_full.val, '[]'::jsonb),
    'global', global.val,
    'historicoGlobal', COALESCE(historico_global.val, '[]'::jsonb),
    'mesesLabels', meses_labels.val
  ) INTO result
  FROM operadores_full, global, historico_global, meses_labels;

  RETURN result;
END;
$function$;

REVOKE ALL ON FUNCTION public.operaciones_stats() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.operaciones_stats() TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.eliminar_pago_proveedor(_pago_id uuid, _motivo text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_pago record;
  v_baja int := 0;
  v_desvinculados int := 0;
  v_costos int := 0;
  v_anticipos int := 0;
BEGIN
  SELECT id, proveedor_factura_id, organization_id, deleted_at, monto, moneda, lote_id
    INTO v_pago
  FROM public.pagos_proveedor
  WHERE id = _pago_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PAGO_NO_ENCONTRADO: el pago % no existe', _pago_id USING ERRCODE = 'P0002';
  END IF;

  IF NOT public.rls_tenant_scope_ok(v_pago.organization_id)
     OR v_pago.organization_id IS DISTINCT FROM public.org_scope() THEN
    RAISE EXCEPTION 'LC_ORG_FORBIDDEN: el pago pertenece a otra organizacion'
      USING ERRCODE = '42501';
  END IF;

  IF NOT public.has_any_role_in_org_exact(v_uid,
       ARRAY['super_admin','admin','admin_org','contador','tesorero','ejecutivo_cobranza']::public.app_role[],
       v_pago.organization_id) THEN
    RAISE EXCEPTION 'LC_PAGO_SIN_PERMISO: tu rol no puede eliminar pagos'
      USING ERRCODE = '42501';
  END IF;

  IF v_pago.deleted_at IS NOT NULL THEN
    RETURN jsonb_build_object(
      'pago_id', _pago_id, 'ya_eliminado', true,
      'movimientos_baja', 0, 'movimientos_desvinculados', 0, 'costos_recalculados', 0,
      'anticipos_revertidos', 0
    );
  END IF;

  PERFORM 1 FROM public.proveedor_facturas
   WHERE id = v_pago.proveedor_factura_id AND organization_id = v_pago.organization_id
   FOR UPDATE;

  IF v_pago.lote_id IS NOT NULL THEN
    RAISE EXCEPTION 'LC_PAGO_LOTE_NO_ELIMINABLE: revierte el lote completo para conservar sus aplicaciones'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.pagos_proveedor
     SET deleted_at = now(), deleted_by = v_uid
   WHERE id = _pago_id AND deleted_at IS NULL;

  WITH rev AS (
    UPDATE public.anticipos_aplicaciones
       SET deleted_at = now(), deleted_by = v_uid, updated_at = now()
     WHERE pago_proveedor_id = _pago_id
       AND organization_id = v_pago.organization_id
       AND deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*) INTO v_anticipos FROM rev;

  -- Ola E1 · N21: sólo los movimientos GENERADOS por el pago (hash_dedupe) se
  -- dan de baja; los movimientos bancarios reales del estado de cuenta se
  -- desvinculan más abajo (nunca se borran).
  WITH baja AS (
    UPDATE public.bbva_movimientos
       SET deleted_at = now(), deleted_by = v_uid
     WHERE deleted_at IS NULL
       AND organization_id = v_pago.organization_id
       AND hash_dedupe IN ('pago-' || _pago_id::text, 'pago-programado-' || _pago_id::text)
    RETURNING 1
  )
  SELECT count(*) INTO v_baja FROM baja;

  WITH libre AS (
    UPDATE public.bbva_movimientos
       SET pago_proveedor_id = NULL,
           estado_conciliacion = 'Pendiente'::estado_conciliacion,
           conciliado_por = NULL,
           conciliado_at = NULL
     WHERE pago_proveedor_id = _pago_id
       AND organization_id = v_pago.organization_id
       AND deleted_at IS NULL
    RETURNING 1
  )
  SELECT count(*) INTO v_desvinculados FROM libre;

  SELECT count(DISTINCT pfc.concepto_costo_id) INTO v_costos
  FROM public.proveedor_facturas_conceptos pfc
  WHERE pfc.proveedor_factura_id = v_pago.proveedor_factura_id
    AND pfc.organization_id = v_pago.organization_id
    AND pfc.concepto_costo_id IS NOT NULL;

  INSERT INTO public.bitacora_actividad
    (usuario_id, usuario_email, accion, modulo, entidad_id, detalles, organization_id)
  VALUES (
    COALESCE(v_uid, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE((SELECT u.email FROM auth.users u WHERE u.id = v_uid), 'sistema'),
    'eliminar_pago', 'cxp', v_pago.proveedor_factura_id,
    jsonb_build_object(
      'pago_id', _pago_id,
      'monto', v_pago.monto,
      'moneda', v_pago.moneda,
      'motivo', _motivo,
      'movimientos_baja', v_baja,
      'movimientos_desvinculados', v_desvinculados,
      'costos_recalculados', v_costos,
      'anticipos_revertidos', v_anticipos,
      'atomico', true
    ),
    v_pago.organization_id
  );

  RETURN jsonb_build_object(
    'pago_id', _pago_id,
    'proveedor_factura_id', v_pago.proveedor_factura_id,
    'ya_eliminado', false,
    'movimientos_baja', v_baja,
    'movimientos_desvinculados', v_desvinculados,
    'costos_recalculados', v_costos,
    'anticipos_revertidos', v_anticipos
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.eliminar_pago_proveedor(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.eliminar_pago_proveedor(uuid, text) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.portal_factura_resumen_saldo(p_factura_id uuid)
 RETURNS TABLE(total numeric, pagado numeric, notas_credito numeric, saldo numeric,
               num_pagos integer, num_notas integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_cliente uuid; v_moneda text; v_tc numeric; v_total numeric; v_estado estado_factura;
BEGIN
  SELECT f.cliente_id, f.moneda::text, f.tipo_cambio, f.total, f.estado
    INTO v_cliente, v_moneda, v_tc, v_total, v_estado
  FROM public.facturas f
  WHERE f.id = p_factura_id AND f.deleted_at IS NULL;
  IF NOT FOUND THEN RETURN; END IF;

  IF v_cliente IS NULL
     OR v_cliente NOT IN (SELECT public.current_user_client_ids()) THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH p AS (
    SELECT COALESCE(SUM(pf.monto_aplicado_factura), 0) AS monto, COUNT(*)::int AS n
    FROM public.pagos_factura pf
    WHERE pf.factura_id = p_factura_id AND pf.deleted_at IS NULL
      AND NOT public.pago_rep_anulado(pf.estado_rep)
  ), nc AS (
    SELECT COALESCE(SUM(public.nc_convertida_a_moneda_factura(
             n.monto, n.moneda::text, n.tipo_cambio, v_moneda, v_tc)), 0) AS monto,
           COUNT(*)::int AS n
    FROM public.factura_notas_credito n
    WHERE n.factura_id = p_factura_id AND n.deleted_at IS NULL AND n.estado IN ('Timbrada', 'Aplicada')
  )
  SELECT COALESCE(v_total, 0), p.monto, nc.monto,
         CASE WHEN v_estado IN ('Cancelada','Sustituida') THEN 0
              ELSE COALESCE(v_total, 0) - p.monto - nc.monto END,
         p.n, nc.n
  FROM p, nc;
END;
$function$;

REVOKE ALL ON FUNCTION public.portal_factura_resumen_saldo(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.portal_factura_resumen_saldo(uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.registrar_traspaso_bancario(p_cuenta_origen_id uuid, p_cuenta_destino_id uuid, p_fecha date, p_monto_origen numeric, p_tipo_cambio numeric DEFAULT NULL::numeric, p_comision numeric DEFAULT 0, p_concepto text DEFAULT ''::text, p_referencia text DEFAULT ''::text, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
  IF COALESCE(p_monto_origen, 0) <= 0 THEN
    RAISE EXCEPTION 'LC_TRASPASO_MONTO_INVALIDO: el monto debe ser mayor a cero';
  END IF;
  IF v_comision < 0 THEN
    RAISE EXCEPTION 'LC_TRASPASO_COMISION_INVALIDA: la comisión no puede ser negativa';
  END IF;
  -- D3: fecha obligatoria y nunca futura (canon de fecha de negocio México).
  -- Se valida ANTES de crear el traspaso y sus movimientos bancarios.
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
  -- Defecto 3: p_fecha no puede ser anterior al corte de saldo inicial de
  -- ninguna de las dos cuentas; si no, el movimiento queda conciliado sin
  -- afectar el saldo (o afectando sólo una pierna).
  v_fecha_min_corte := GREATEST(v_origen.fecha_saldo_inicial, v_destino.fecha_saldo_inicial);
  IF p_fecha < v_fecha_min_corte THEN
    RAISE EXCEPTION 'LC_TRASPASO_FECHA_ANTERIOR_CORTE: la fecha del traspaso (%) es anterior a la fecha de corte de saldo inicial de alguna cuenta (mínimo permitido: %). Corrige la fecha del traspaso o la fecha de corte de la cuenta.',
      p_fecha, v_fecha_min_corte
      USING ERRCODE = '22023';
  END IF;
  -- Defecto 2: bloquea ambas cuentas en orden determinista (por id
  -- ascendente) antes de calcular/validar el saldo, para que dos
  -- traspasos concurrentes desde la misma cuenta origen no lean el mismo
  -- saldo disponible. El orden fijo evita deadlocks cuando dos traspasos
  -- cruzan origen/destino entre sí.
  -- MNY: el candado pasa por `_lock_cuenta_bancaria` (SECURITY DEFINER).
  -- Con `FOR UPDATE` directo, un rol con sólo lectura sobre cuentas
  -- (contador) no bloqueaba nada y la protección quedaba inerte.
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
    IF p_tipo_cambio IS NULL OR p_tipo_cambio <= 0 THEN
      RAISE EXCEPTION 'LC_TRASPASO_TC_REQUERIDO: captura el tipo de cambio para un traspaso entre monedas distintas';
    END IF;
    v_tc := p_tipo_cambio;
    v_monto_destino := ROUND(p_monto_origen * v_tc, 2);
  END IF;
  -- B-6 (v14): monto + comisión no pueden exceder el saldo de la cuenta origen.
  -- Se recalcula DESPUÉS de tomar el candado (FOR UPDATE de arriba), así que
  -- ve el saldo ya actualizado por cualquier traspaso concurrente que haya
  -- comitteado mientras esta transacción esperaba el lock.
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
$function$;

REVOKE ALL ON FUNCTION public.registrar_traspaso_bancario(uuid, uuid, date, numeric, numeric, numeric, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registrar_traspaso_bancario(uuid, uuid, date, numeric, numeric, numeric, text, text, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.registrar_traspaso_bancario(uuid, uuid, date, numeric, numeric, numeric, text, text, uuid) TO authenticated, service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public._cxc_reabrir_cortes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_org uuid := OLD.organization_id;
  v_fecha date;
BEGIN
  IF OLD.categoria<>'contabilidad' OR OLD.clave<>'cierre_periodo_fecha' THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' AND NEW.categoria='contabilidad' AND NEW.clave='cierre_periodo_fecha' THEN
    v_fecha := NULLIF(btrim(NEW.valor #>> '{}'), '')::date;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('cierre-contable:' || v_org::text,0));
  UPDATE public.cxc_cortes SET reabierto_en=now()
    WHERE organization_id=v_org AND reabierto_en IS NULL AND (v_fecha IS NULL OR fecha>v_fecha);
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public._cxc_reabrir_cortes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._cxc_reabrir_cortes() TO service_role;

--> statement-breakpoint

CREATE OR REPLACE FUNCTION public.calcular_comision_pago(p_pago_factura_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pago RECORD; v_factura RECORD;
  v_emb_ids uuid[]; v_emb_vivos uuid[];
  v_embarque_id uuid; v_vendedora_id uuid; v_vendedoras uuid[];
  v_tc_usd numeric; v_tc_eur numeric;
  v_pct numeric(5,2); v_ingresos_mxn numeric(14,2); v_costos_mxn numeric(14,2);
  v_utilidad numeric(14,2); v_cobrado_mxn numeric(14,2);
  v_proporcion numeric(14,8); v_comision_mxn numeric(14,2); v_nota text;
  v_tc_pago numeric; v_tc_factura numeric;
  v_req_usd boolean := false; v_req_eur boolean := false;
  v_cliente_id uuid;
  v_venta_neta_mxn numeric(14,2);
  v_cobrado_acotado numeric(14,2);
  v_cobrado_base_mxn numeric(14,2);
BEGIN
  SELECT * INTO v_pago FROM pagos_factura WHERE id = p_pago_factura_id;
  -- v13.823.287: un pago con REP cancelado esta anulado y se revierte igual
  -- que un pago eliminado (Cancelada, o Por recuperar si ya se liquido).
  IF NOT FOUND OR v_pago.deleted_at IS NOT NULL OR public.pago_rep_anulado(v_pago.estado_rep) THEN
    UPDATE comisiones_devengadas
       SET estado = 'Cancelada', comision_mxn = 0
     WHERE pago_factura_id = p_pago_factura_id
       AND estado NOT IN ('Liquidada', 'Por recuperar')
       AND NOT (estado = 'Cancelada' AND COALESCE(estado_previo_liquidacion = 'Por recuperar', false));
    -- QA-R2 N-07: el pago (respaldo) desaparece pero la comision ya fue
    -- liquidada: no se cancela en silencio, se marca para recuperacion.
    UPDATE comisiones_devengadas
       SET estado = 'Por recuperar',
           nota = trim(both ' ' FROM COALESCE(nota,'') || ' [auto] pago anulado o eliminado con comision liquidada'),
           updated_at = now()
     WHERE pago_factura_id = p_pago_factura_id AND estado = 'Liquidada';
    RETURN;
  END IF;

  SELECT * INTO v_factura FROM facturas WHERE id = v_pago.factura_id;
  IF NOT FOUND THEN RETURN; END IF;

  -- O2.4: embarque directo o embarques del puente consolidado.
  v_emb_ids := COALESCE(public.comision_embarques_de_factura(v_factura.id), ARRAY[]::uuid[]);

  IF COALESCE(array_length(v_emb_ids, 1), 0) = 0 THEN
    -- Antes: comisión 0 en silencio. Ahora queda en la cola de recálculo.
    PERFORM public.registrar_comision_pendiente(
      v_pago.organization_id, v_pago.id, 'consolidada_sin_embarque',
      'La factura no tiene embarque directo ni vinculo activo en factura_embarques',
      '', '');
    INSERT INTO comisiones_devengadas (
      organization_id, pago_factura_id, embarque_id, factura_id, vendedora_id,
      monto_cobrado_mxn, utilidad_prorrateada_mxn, porcentaje_aplicado,
      comision_mxn, estado, nota)
    VALUES (
      v_pago.organization_id, v_pago.id, NULL, v_factura.id, NULL,
      0, 0, 0, 0, 'Devengada', 'Sin embarque asociado: pendiente de recálculo (ver cola)')
    ON CONFLICT (pago_factura_id) DO UPDATE
      SET nota = EXCLUDED.nota, updated_at = now()
      WHERE comisiones_devengadas.estado NOT IN ('Liquidada', 'Por recuperar')
        AND NOT (comisiones_devengadas.estado = 'Cancelada'
                 AND COALESCE(comisiones_devengadas.estado_previo_liquidacion = 'Por recuperar', false));
    RETURN;
  END IF;

  SELECT COALESCE(ARRAY_AGG(e.id), ARRAY[]::uuid[]) INTO v_emb_vivos
    FROM embarques e
   WHERE e.id = ANY(v_emb_ids)
     AND NOT public.resolver_sin_comision(e.id);

  IF COALESCE(array_length(v_emb_vivos, 1), 0) = 0 THEN
    UPDATE comisiones_devengadas
       SET estado = 'Cancelada', comision_mxn = 0,
           nota = 'Embarque excluido de comisión', updated_at = now()
     WHERE pago_factura_id = p_pago_factura_id
       AND estado NOT IN ('Liquidada', 'Por recuperar')
       AND NOT (estado = 'Cancelada' AND COALESCE(estado_previo_liquidacion = 'Por recuperar', false));
    -- QA-R2 N-07: embarque excluido con comision ya liquidada -> por recuperar.
    UPDATE comisiones_devengadas
       SET estado = 'Por recuperar',
           nota = trim(both ' ' FROM COALESCE(nota,'') || ' [auto] embarque excluido con comision liquidada'),
           updated_at = now()
     WHERE pago_factura_id = p_pago_factura_id AND estado = 'Liquidada';
    RETURN;
  END IF;

  SELECT COALESCE(MAX(NULLIF(e.tipo_cambio_usd, 0)), 0),
         COALESCE(MAX(NULLIF(e.tipo_cambio_eur, 0)), 0)
    INTO v_tc_usd, v_tc_eur
    FROM embarques e WHERE e.id = ANY(v_emb_vivos);

  -- Embarque titular: el de mayor venta neta (ancla del renglón devengado).
  SELECT e.id INTO v_embarque_id
    FROM embarques e
   WHERE e.id = ANY(v_emb_vivos)
   ORDER BY public.venta_embarque_mxn_neta(e.id, NULLIF(v_tc_usd,0), NULLIF(v_tc_eur,0)) DESC,
            e.id
   LIMIT 1;

  SELECT COALESCE(ARRAY_AGG(DISTINCT e.vendedora_id), ARRAY[]::uuid[])
    INTO v_vendedoras
    FROM embarques e
   WHERE e.id = ANY(v_emb_vivos) AND e.vendedora_id IS NOT NULL;

  BEGIN
    v_tc_factura := NULLIF(v_factura.tipo_cambio, 0);
    IF v_pago.monto_aplicado_factura IS NOT NULL THEN
      IF v_factura.moneda::text = 'MXN' THEN
        v_cobrado_mxn := v_pago.monto_aplicado_factura;
      ELSE
        v_cobrado_mxn := public.convertir_a_mxn(
          v_pago.monto_aplicado_factura,
          v_factura.moneda::text,
          COALESCE(v_tc_factura, NULLIF(v_tc_usd, 0)),
          COALESCE(v_tc_factura, NULLIF(v_tc_eur, 0))
        );
      END IF;
    ELSIF v_pago.moneda::text = 'MXN' THEN
      v_cobrado_mxn := v_pago.monto;
    ELSE
      v_tc_pago := COALESCE(NULLIF(v_pago.tipo_cambio, 0), NULL);
      IF v_tc_pago IS NOT NULL AND v_tc_pago > 1 THEN
        v_cobrado_mxn := v_pago.monto * v_tc_pago;
      ELSE
        v_cobrado_mxn := public.convertir_a_mxn(
          v_pago.monto,
          v_pago.moneda::text, NULLIF(v_tc_usd, 0), NULLIF(v_tc_eur, 0)
        );
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    v_cobrado_mxn := 0;
    PERFORM public.registrar_comision_pendiente(
      v_pago.organization_id, v_pago.id, 'cobrado_mxn',
      'No se pudo valuar lo cobrado a MXN', SQLSTATE, SQLERRM);
  END;

  IF COALESCE(array_length(v_vendedoras, 1), 0) = 0 THEN
    INSERT INTO comisiones_devengadas (
      organization_id, pago_factura_id, embarque_id, factura_id, vendedora_id,
      monto_cobrado_mxn, utilidad_prorrateada_mxn, porcentaje_aplicado,
      comision_mxn, estado, nota)
    VALUES (
      v_pago.organization_id, v_pago.id, v_embarque_id, v_factura.id, NULL,
      v_cobrado_mxn, 0, 0, 0, 'Devengada', 'Sin vendedora asignada al embarque')
    ON CONFLICT (pago_factura_id) DO UPDATE
      SET monto_cobrado_mxn = EXCLUDED.monto_cobrado_mxn,
          utilidad_prorrateada_mxn = 0, porcentaje_aplicado = 0,
          comision_mxn = 0, nota = EXCLUDED.nota,
          embarque_id = EXCLUDED.embarque_id, updated_at = now()
      WHERE comisiones_devengadas.estado NOT IN ('Liquidada', 'Por recuperar')
        AND NOT (comisiones_devengadas.estado = 'Cancelada'
                 AND COALESCE(comisiones_devengadas.estado_previo_liquidacion = 'Por recuperar', false));
    RETURN;
  END IF;

  IF array_length(v_vendedoras, 1) > 1 THEN
    -- Consolidada con vendedoras distintas: no se puede repartir en un solo
    -- renglón; se encola para resolución manual en lugar de grabar 0 mudo.
    PERFORM public.registrar_comision_pendiente(
      v_pago.organization_id, v_pago.id, 'consolidada_vendedoras_distintas',
      'La factura consolidada agrupa embarques con vendedoras distintas', '', '');
    INSERT INTO comisiones_devengadas (
      organization_id, pago_factura_id, embarque_id, factura_id, vendedora_id,
      monto_cobrado_mxn, utilidad_prorrateada_mxn, porcentaje_aplicado,
      comision_mxn, estado, nota)
    VALUES (
      v_pago.organization_id, v_pago.id, v_embarque_id, v_factura.id, NULL,
      v_cobrado_mxn, 0, 0, 0, 'Devengada',
      'Consolidada con vendedoras distintas: pendiente de recálculo (ver cola)')
    ON CONFLICT (pago_factura_id) DO UPDATE
      SET monto_cobrado_mxn = EXCLUDED.monto_cobrado_mxn,
          utilidad_prorrateada_mxn = 0, porcentaje_aplicado = 0,
          comision_mxn = 0, nota = EXCLUDED.nota,
          embarque_id = EXCLUDED.embarque_id, updated_at = now()
      WHERE comisiones_devengadas.estado NOT IN ('Liquidada', 'Por recuperar')
        AND NOT (comisiones_devengadas.estado = 'Cancelada'
                 AND COALESCE(comisiones_devengadas.estado_previo_liquidacion = 'Por recuperar', false));
    RETURN;
  END IF;

  v_vendedora_id := v_vendedoras[1];
  v_cliente_id := v_factura.cliente_id;
  v_pct := COALESCE(public.resolver_porcentaje_comision(
             v_pago.organization_id, v_vendedora_id, v_cliente_id, v_embarque_id), 0);

  BEGIN
    SELECT COALESCE(SUM(public.convertir_a_mxn(
             cv.total, cv.moneda::text,
             NULLIF(v_tc_usd, 0), NULLIF(v_tc_eur, 0))), 0)
      INTO v_ingresos_mxn
      FROM conceptos_venta cv
     WHERE cv.embarque_id = ANY(v_emb_vivos) AND cv.deleted_at IS NULL;

    SELECT COALESCE(SUM(public.convertir_a_mxn(
             cc.monto, cc.moneda::text,
             NULLIF(v_tc_usd, 0), NULLIF(v_tc_eur, 0))), 0)
      INTO v_costos_mxn
      FROM conceptos_costo cc
     WHERE cc.embarque_id = ANY(v_emb_vivos) AND cc.deleted_at IS NULL;

    SELECT COALESCE(bool_or(m.moneda::text = 'USD'), false),
           COALESCE(bool_or(m.moneda::text = 'EUR'), false)
      INTO v_req_usd, v_req_eur
      FROM (
        SELECT moneda FROM conceptos_venta
         WHERE embarque_id = ANY(v_emb_vivos) AND deleted_at IS NULL
        UNION ALL
        SELECT moneda FROM conceptos_costo
         WHERE embarque_id = ANY(v_emb_vivos) AND deleted_at IS NULL
      ) m;

    v_utilidad := v_ingresos_mxn - v_costos_mxn;

    -- O2.1/O2.3: venta de los embarques, neta de notas de crédito.
    SELECT COALESCE(SUM(public.venta_embarque_mxn_neta(
             e.id, NULLIF(v_tc_usd, 0), NULLIF(v_tc_eur, 0))), 0)
      INTO v_venta_neta_mxn
      FROM embarques e WHERE e.id = ANY(v_emb_vivos);

    -- El pago incluye IVA y puede incluir retenciones; la venta/utilidad no.
    -- Convertirlo a base antes del prorrateo hace que un pago unico y varias
    -- parcialidades del mismo CFDI devenguen la misma comision en total.
    -- Facturas legadas con subtotal=0 conservan el total como base de respaldo.
    v_cobrado_base_mxn := CASE
      WHEN COALESCE(v_factura.total, 0) > 0 THEN
        ROUND(GREATEST(COALESCE(v_cobrado_mxn, 0), 0)
              * GREATEST(COALESCE(NULLIF(v_factura.subtotal, 0), v_factura.total), 0)
              / v_factura.total, 2)
      ELSE 0
    END;

    -- B-4: la nota de crédito sigue acotando la base cobrada; cobrar una
    -- factura completa con NC no debe pagar sobre venta acreditada.
    v_cobrado_acotado := LEAST(v_cobrado_base_mxn,
                               GREATEST(COALESCE(v_venta_neta_mxn, 0), 0));

    IF COALESCE(v_ingresos_mxn, 0) > 0 THEN
      v_proporcion := LEAST(v_cobrado_acotado / v_ingresos_mxn, 1);
    ELSIF COALESCE(v_venta_neta_mxn, 0) > 0 THEN
      v_proporcion := LEAST(v_cobrado_base_mxn / v_venta_neta_mxn, 1);
    ELSE
      v_proporcion := 0;
    END IF;

    -- QA-R2 N-07: la comision nunca es negativa.
    v_comision_mxn := GREATEST(0, ROUND(v_utilidad * v_proporcion * (v_pct / 100.0), 2));
    v_nota := CASE
      WHEN v_costos_mxn = 0 THEN 'Costos del embarque pendientes'
      WHEN (v_req_usd AND v_tc_usd = 0) OR (v_req_eur AND v_tc_eur = 0)
        THEN 'Tipos de cambio del embarque incompletos'
      WHEN COALESCE(v_venta_neta_mxn, 0) <= 0
        THEN 'Venta del embarque pendiente de captura'
      ELSE NULL
    END;
  EXCEPTION WHEN OTHERS THEN
    v_ingresos_mxn := 0;
    v_costos_mxn := 0;
    v_utilidad := 0;
    v_proporcion := 0;
    v_comision_mxn := 0;
    v_nota := 'Comisión en 0: pendiente de recálculo (ver cola)';
    PERFORM public.registrar_comision_pendiente(
      v_pago.organization_id, v_pago.id, 'utilidad_embarque',
      'No se pudo calcular la utilidad del embarque', SQLSTATE, SQLERRM);
  END;

  INSERT INTO comisiones_devengadas (
    organization_id, pago_factura_id, embarque_id, factura_id, vendedora_id,
    monto_cobrado_mxn, utilidad_prorrateada_mxn, porcentaje_aplicado,
    comision_mxn, estado, nota)
  VALUES (
    v_pago.organization_id, v_pago.id, v_embarque_id, v_factura.id, v_vendedora_id,
    v_cobrado_mxn, ROUND(v_utilidad * v_proporcion, 2), v_pct, v_comision_mxn,
    'Devengada', v_nota)
  ON CONFLICT (pago_factura_id) DO UPDATE
    SET monto_cobrado_mxn = EXCLUDED.monto_cobrado_mxn,
        utilidad_prorrateada_mxn = EXCLUDED.utilidad_prorrateada_mxn,
        porcentaje_aplicado = EXCLUDED.porcentaje_aplicado,
        comision_mxn = EXCLUDED.comision_mxn,
        nota = EXCLUDED.nota,
        embarque_id = EXCLUDED.embarque_id,
        vendedora_id = EXCLUDED.vendedora_id,
        updated_at = now()
    WHERE comisiones_devengadas.estado NOT IN ('Liquidada', 'Por recuperar')
      AND NOT (comisiones_devengadas.estado = 'Cancelada'
               AND COALESCE(comisiones_devengadas.estado_previo_liquidacion = 'Por recuperar', false));
END;
$function$;

REVOKE ALL ON FUNCTION public.calcular_comision_pago(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.calcular_comision_pago(uuid) TO service_role;

--> statement-breakpoint

-- Portal: deleted_at IS NULL en las 5 politicas Cliente read own *
DROP POLICY IF EXISTS "Cliente read own conceptos_venta" ON public.conceptos_venta;
CREATE POLICY "Cliente read own conceptos_venta" ON public.conceptos_venta
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (SELECT public.has_role((SELECT auth.uid() AS uid), 'cliente'::public.app_role) AS has_role)
    AND embarque_id IN (
      SELECT e.id FROM public.embarques e
      WHERE e.deleted_at IS NULL AND e.cliente_id IN (SELECT public.current_user_client_ids() AS current_user_client_ids)
    )
  );

DROP POLICY IF EXISTS "Cliente read own pagos_factura" ON public.pagos_factura;
CREATE POLICY "Cliente read own pagos_factura" ON public.pagos_factura
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (SELECT public.has_role((SELECT auth.uid() AS uid), 'cliente'::public.app_role) AS has_role)
    AND factura_id IN (
      SELECT f.id FROM public.facturas f
      WHERE f.deleted_at IS NULL AND f.cliente_id IN (SELECT public.current_user_client_ids() AS current_user_client_ids)
    )
  );

DROP POLICY IF EXISTS "Cliente read own pcc" ON public.proforma_conceptos_consolidados;
CREATE POLICY "Cliente read own pcc" ON public.proforma_conceptos_consolidados
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (SELECT public.has_role((SELECT auth.uid() AS uid), 'cliente'::public.app_role) AS has_role)
    AND proforma_id IN (
      SELECT p.id FROM public.proformas p
      WHERE p.deleted_at IS NULL AND p.cliente_id IN (SELECT public.current_user_client_ids() AS current_user_client_ids)
    )
  );

DROP POLICY IF EXISTS "Cliente read own proformas" ON public.proformas;
CREATE POLICY "Cliente read own proformas" ON public.proformas
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (SELECT public.has_role((SELECT auth.uid() AS uid), 'cliente'::public.app_role) AS has_role)
    AND cliente_id IN (SELECT public.current_user_client_ids() AS current_user_client_ids)
  );

DROP POLICY IF EXISTS "Cliente read own tracking_externo" ON public.tracking_externo;
CREATE POLICY "Cliente read own tracking_externo" ON public.tracking_externo
  FOR SELECT TO authenticated
  USING (
    deleted_at IS NULL
    AND (SELECT public.has_role((SELECT auth.uid() AS uid), 'cliente'::public.app_role) AS has_role)
    AND embarque_id IN (
      SELECT e.id FROM public.embarques e
      WHERE e.deleted_at IS NULL AND e.cliente_id IN (SELECT public.current_user_client_ids() AS current_user_client_ids)
    )
  );

--> statement-breakpoint

-- Plantillas de cotizacion: solo dueno o admin/gerente comercial
DROP POLICY IF EXISTS "Editar plantillas propias o admin/gerente de la org" ON public.cotizacion_plantillas;
CREATE POLICY "Editar plantillas propias o admin/gerente de la org" ON public.cotizacion_plantillas
  FOR UPDATE TO authenticated
  USING (
    public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND (
      usuario_id = (SELECT auth.uid() AS uid)
      OR public.has_any_role_in_org_exact((SELECT auth.uid() AS uid), ARRAY['admin','admin_org','gerente_comercial','super_admin']::public.app_role[], organization_id)
    )
  )
  WITH CHECK (
    public.rls_tenant_scope_ok(organization_id)
    AND organization_id = public.org_scope()
    AND (
      usuario_id = (SELECT auth.uid() AS uid)
      OR public.has_any_role_in_org_exact((SELECT auth.uid() AS uid), ARRAY['admin','admin_org','gerente_comercial','super_admin']::public.app_role[], organization_id)
    )
  );

--> statement-breakpoint

-- costeo_cargos_fob_agente: integridad same-org con costeo_agentes
CREATE OR REPLACE FUNCTION public._costeo_cargo_fob_agente_misma_org()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.costeo_agentes a
    WHERE a.id = NEW.agente_id AND a.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'LC_CARGO_FOB_AGENTE_ORG_MISMATCH' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public._costeo_cargo_fob_agente_misma_org() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._costeo_cargo_fob_agente_misma_org() TO service_role;

DROP TRIGGER IF EXISTS trg_costeo_cargo_fob_agente_misma_org ON public.costeo_cargos_fob_agente;
CREATE TRIGGER trg_costeo_cargo_fob_agente_misma_org
  BEFORE INSERT OR UPDATE ON public.costeo_cargos_fob_agente
  FOR EACH ROW EXECUTE FUNCTION public._costeo_cargo_fob_agente_misma_org();

-- costeo_tarifa_tramos: incluir super_admin y agente_carga dueno de borrador/rechazada
DROP POLICY IF EXISTS "costeo_tramos_write_org" ON public.costeo_tarifa_tramos;
CREATE POLICY "costeo_tramos_write_org" ON public.costeo_tarifa_tramos
  FOR ALL TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.costeo_tarifas t
      LEFT JOIN public.organization_members m
        ON m.organization_id = t.organization_id AND m.user_id = (SELECT auth.uid())
      WHERE t.id = costeo_tarifa_tramos.tarifa_id
        AND t.organization_id = costeo_tarifa_tramos.organization_id
        AND (
          (m.role::text = ANY (ARRAY['admin','admin_org','gerente_operaciones','ejecutivo_pricing','operador','coordinador_logistico']))
          OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
          OR (
            public.has_role((SELECT auth.uid()), 'agente_carga'::public.app_role)
            AND t.agente_id = public.current_agente_id()
            AND t.organization_id = public.current_agente_org()
            AND t.estado_aprobacion = ANY (ARRAY['borrador'::text, 'rechazada'::text])
          )
        )
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.costeo_tarifas t
      LEFT JOIN public.organization_members m
        ON m.organization_id = t.organization_id AND m.user_id = (SELECT auth.uid())
      WHERE t.id = costeo_tarifa_tramos.tarifa_id
        AND t.organization_id = costeo_tarifa_tramos.organization_id
        AND (
          (m.role::text = ANY (ARRAY['admin','admin_org','gerente_operaciones','ejecutivo_pricing','operador','coordinador_logistico']))
          OR (SELECT public.has_role((SELECT auth.uid()), 'super_admin'::public.app_role))
          OR (
            public.has_role((SELECT auth.uid()), 'agente_carga'::public.app_role)
            AND t.agente_id = public.current_agente_id()
            AND t.organization_id = public.current_agente_org()
            AND t.estado_aprobacion = ANY (ARRAY['borrador'::text, 'rechazada'::text])
          )
        )
    )
  );

--> statement-breakpoint

-- Cierre de funciones de trigger solo ejecutables por PostgreSQL/service_role
REVOKE ALL ON FUNCTION public._crm_sol_pricing_before_upd() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._crm_sol_pricing_before_upd() TO service_role;

REVOKE ALL ON FUNCTION public.assert_movimiento_pago_consistente() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assert_movimiento_pago_consistente() TO service_role;

-- Update mirror note: assert_movimiento_pago_consistente only changes ACL here.

--> statement-breakpoint

-- CO-068: backfill idempotente de fecha efectiva de entrega para embarques historicos entregados sin fila aprobada
INSERT INTO public.embarque_fechas_entrega (
  id, organization_id, embarque_id, fecha_anterior, fecha_propuesta,
  motivo, solicitado_por, solicitado_en, estado, resuelto_por, resuelto_en, motivo_resolucion
)
SELECT
  gen_random_uuid(),
  e.organization_id,
  e.id,
  NULL,
  COALESCE(
    (SELECT max((ev.fecha AT TIME ZONE 'America/Mexico_City')::date)
     FROM public.eventos_embarque ev
     WHERE ev.embarque_id = e.id AND ev.deleted_at IS NULL AND ev.tipo = 'Entrega'),
    e.fecha_llegada_real::date,
    e.eta,
    e.etd,
    (e.created_at AT TIME ZONE 'America/Mexico_City')::date
  ),
  'Backfill histórico CO-068 desde evento/fecha de llegada registrada',
  COALESCE(
    e.created_by,
    (SELECT om.user_id FROM public.organization_members om
     WHERE om.organization_id = e.organization_id
     ORDER BY CASE WHEN om.role IN ('admin_org','admin') THEN 0 ELSE 1 END, om.created_at LIMIT 1),
    '00000000-0000-0000-0000-000000000000'::uuid
  ),
  now(),
  'aprobada',
  COALESCE(
    e.created_by,
    (SELECT om.user_id FROM public.organization_members om
     WHERE om.organization_id = e.organization_id
     ORDER BY CASE WHEN om.role IN ('admin_org','admin') THEN 0 ELSE 1 END, om.created_at LIMIT 1),
    '00000000-0000-0000-0000-000000000000'::uuid
  ),
  now(),
  'Backfill automático CO-068'
FROM public.embarques e
WHERE e.estado::text IN ('Entregado', 'EIR', 'Por liquidar', 'Cerrado')
  AND e.deleted_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM public.embarque_fechas_entrega f
    WHERE f.embarque_id = e.id AND f.estado = 'aprobada'
  );

CREATE INDEX IF NOT EXISTS embarque_fechas_entrega_doc_idx
  ON public.embarque_fechas_entrega (documento_id)
  WHERE documento_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS costeo_tarifa_tramos_org_tarifa_idx
  ON public.costeo_tarifa_tramos (organization_id, tarifa_id);

DROP INDEX IF EXISTS public.costeo_tarifa_tramos_tarifa_idx;
