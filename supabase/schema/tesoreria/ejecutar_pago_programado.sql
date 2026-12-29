-- Espejo de drizzle/migrations/0265_pago_proveedor_fecha_libre_2.sql.
-- La fecha del pago puede ser anterior a la emisión de la factura.
-- Auditorías 103/108: efectivo sin banco y valuación explícita del pago.

CREATE OR REPLACE FUNCTION public.ejecutar_pago_programado(p_factura_id uuid, p_cuenta_bancaria_id uuid, p_fecha date, p_monto numeric, p_metodo_pago text DEFAULT 'Transferencia'::text, p_referencia text DEFAULT ''::text, p_request_id uuid DEFAULT NULL::uuid, p_tipo_cambio numeric DEFAULT NULL::numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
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
  v_pago_revertido boolean;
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
    -- A replay confirms only the original payment, including legacy cached results.
    -- La reversión bloquea la factura antes de modificar el pago.
    SELECT p.deleted_at IS NOT NULL INTO v_pago_revertido
      FROM public.pagos_proveedor p
      WHERE p.id = (v_cached->>'pago_id')::uuid AND p.organization_id = v_org
        AND p.proveedor_factura_id = p_factura_id AND p.monto = p_monto
        AND p.fecha_pago = p_fecha AND p.metodo_pago IS NOT DISTINCT FROM p_metodo_pago
        AND COALESCE(p.referencia, '') = COALESCE(p_referencia, '')
        AND p.cuenta_bancaria_id IS NOT DISTINCT FROM (CASE WHEN v_efectivo THEN NULL ELSE p_cuenta_bancaria_id END)
        AND p.tipo_cambio_usd IS NOT DISTINCT FROM (CASE WHEN v_factura.moneda = 'MXN' THEN NULL ELSE p_tipo_cambio END)
    ;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: El intento corresponde a otro pago. Verifica el registro original.' USING ERRCODE = '22023';
    END IF;
    IF v_pago_revertido THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_REVERTIDO: El pago de este intento ya fue revertido. Revisa el saldo antes de registrar un pago nuevo.'
        USING ERRCODE = '22023';
    END IF;
    RETURN v_cached - 'organization_id';
  END IF;
  IF v_factura.fecha_programada_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_SIN_PROGRAMACION: la factura no tiene fecha programada de pago; prográmala antes de ejecutarla.'
      USING ERRCODE = 'P0001';
  END IF;
  IF p_fecha IS NULL
     OR p_fecha > public.fecha_negocio_mx() THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: la fecha del pago (%) no puede ser futura a hoy (%).',
      p_fecha, public.fecha_negocio_mx() USING ERRCODE = 'P0001';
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
    IF (p_fecha >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
       AND p_monto > v_saldo_cuenta + 0.005 THEN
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
      p_monto, 0, CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END,
      'pago-programado-' || v_pago.id::text,
      'Conciliado', v_pago.id, v_uid, now(), v_uid
    )
    RETURNING id INTO v_mov_id;
  END IF;
  v_resp := jsonb_build_object(
    'pago_id', v_pago.id,
    'movimiento_id', v_mov_id,
    'saldo_cuenta_restante', CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END,
    'organization_id', v_org
  );
  PERFORM public.idempotency_store(p_request_id, v_resp);
  RETURN v_resp - 'organization_id';
END;
$$;

REVOKE ALL ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) FROM anon;
GRANT EXECUTE ON FUNCTION public.ejecutar_pago_programado(uuid, uuid, date, numeric, text, text, uuid, numeric) TO authenticated, service_role;
