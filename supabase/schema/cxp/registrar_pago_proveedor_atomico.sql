-- Espejo de drizzle/migrations/0264_pago_proveedor_fecha_libre.sql.
-- La fecha del pago puede ser anterior a la emisión de la factura.
-- MNY (20260917180259): el candado de la cuenta bancaria pasa por
-- `_lock_cuenta_bancaria` (SECURITY DEFINER) para que un `contador` pueda
-- registrar pagos; antes el FOR UPDATE directo no veía la fila y la RPC
-- respondía LC_PAGO_CUENTA_INEXISTENTE sobre cuentas existentes y activas.
-- Al modificar: edita ESTE archivo y genera la migración con el mismo cuerpo.

CREATE OR REPLACE FUNCTION public.registrar_pago_proveedor_atomico(p_factura_id uuid, p_fecha_pago date, p_monto numeric, p_moneda text, p_metodo_pago text, p_referencia text DEFAULT ''::text, p_cuenta_bancaria_id uuid DEFAULT NULL::uuid, p_notas text DEFAULT ''::text, p_tipo_cambio_usd numeric DEFAULT NULL::numeric, p_diferencia_cambiaria_mxn numeric DEFAULT NULL::numeric, p_client_request_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
DECLARE
  v_org        uuid;
  v_emision    date;
  v_hoy_mx     date := public.fecha_negocio_mx();
  v_pago_id    uuid;
  v_mov_id     uuid;
  -- Los reintentos idénticos retornan antes del alta.
  v_cta_org    uuid;
  v_cta_mon    text;
  v_cta_activa boolean;
  v_cargo      numeric;
  v_saldo_cta  numeric;
BEGIN
  IF lower(btrim(p_metodo_pago)) IN ('efectivo','01') THEN
    p_cuenta_bancaria_id := NULL;
  END IF;

  IF p_client_request_id IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('cxp-pago:' || p_client_request_id::text, 0));
    SELECT id INTO v_pago_id FROM public.pagos_proveedor
     WHERE client_request_id = p_client_request_id AND deleted_at IS NULL;
    IF v_pago_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.pagos_proveedor p
        WHERE p.id = v_pago_id AND p.organization_id = public.org_scope()
          AND ROW(p.proveedor_factura_id, p.fecha_pago, p.monto, p.moneda::text,
                  p.metodo_pago, p.referencia, p.cuenta_bancaria_id, p.notas,
                  p.tipo_cambio_usd, p.diferencia_cambiaria_mxn)
          IS NOT DISTINCT FROM
              ROW(p_factura_id, p_fecha_pago, p_monto, p_moneda, p_metodo_pago,
                  coalesce(p_referencia,''), p_cuenta_bancaria_id, coalesce(p_notas,''),
                  nullif(p_tipo_cambio_usd,0), p_diferencia_cambiaria_mxn)
      ) THEN
        RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: La solicitud ya registró un pago diferente.';
      END IF;
      -- Reintento del mismo submit: devolvemos el pago ya creado y
      -- aseguramos (reparamos) su movimiento bancario. Nunca 23505.
      v_mov_id := public._asegurar_movimiento_pago_proveedor(v_pago_id);
      RETURN jsonb_build_object('pago_id', v_pago_id, 'movimiento_id', v_mov_id, 'reintento', true);
    END IF;
  END IF;

  SELECT organization_id, fecha_emision INTO v_org, v_emision
    FROM public.proveedor_facturas
   WHERE id = p_factura_id AND deleted_at IS NULL;
  IF v_org IS NULL THEN
    RAISE EXCEPTION 'LC_CXP_NO_EXISTE: la factura de proveedor no existe o fue eliminada' USING ERRCODE = 'P0001';
  END IF;

  -- N8 + Sobregiro estricto: la cuenta bancaria debe existir, estar activa,
  -- pertenecer a la misma organización y tener saldo disponible suficiente.
  IF p_cuenta_bancaria_id IS NOT NULL THEN
    SELECT c.org_id, c.moneda_txt, c.esta_activa
      INTO v_cta_org, v_cta_mon, v_cta_activa
      FROM public._lock_cuenta_bancaria(p_cuenta_bancaria_id) c;
    IF v_cta_org IS NULL THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_INEXISTENTE: la cuenta bancaria no existe o está dada de baja' USING ERRCODE = 'P0001';
    END IF;
    IF v_cta_org <> v_org THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_OTRA_ORG: la cuenta bancaria pertenece a otra organización' USING ERRCODE = 'P0001';
    END IF;
    IF NOT v_cta_activa THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_INACTIVA: la cuenta bancaria está inactiva y no admite pagos' USING ERRCODE = 'P0001';
    END IF;

    v_cargo := p_monto;
    IF v_cta_mon IS DISTINCT FROM p_moneda THEN
      IF COALESCE(p_tipo_cambio_usd, 0) <= 0 OR p_tipo_cambio_usd::text IN ('NaN','Infinity','-Infinity') THEN
        RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: el pago es en % y la cuenta en %, pero el pago no tiene tipo de cambio registrado',
          p_moneda, v_cta_mon USING ERRCODE = 'P0001';
      END IF;
      IF p_moneda = 'USD' AND v_cta_mon = 'MXN' THEN
        v_cargo := p_monto * p_tipo_cambio_usd;
      ELSIF p_moneda = 'MXN' AND v_cta_mon = 'USD' THEN
        v_cargo := p_monto / p_tipo_cambio_usd;
      END IF;
    END IF;

    v_saldo_cta := COALESCE(public.saldo_cuenta_bancaria(p_cuenta_bancaria_id), 0);
    IF ROUND(v_cargo, 2) > ROUND(v_saldo_cta, 2) + 0.005 THEN
      RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: El saldo disponible de la cuenta (%) es insuficiente para cubrir el pago (%).',
        ROUND(v_saldo_cta, 2), ROUND(v_cargo, 2) USING ERRCODE = '22023';
    END IF;
  END IF;

  -- D4: canon de fecha de negocio México, igual que el lote.
  IF p_fecha_pago IS NULL THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_INVALIDA: captura la fecha del pago' USING ERRCODE = '22023';
  END IF;
  IF p_fecha_pago > v_hoy_mx THEN
    RAISE EXCEPTION 'LC_PAGO_FECHA_FUTURA: la fecha del pago (%) no puede ser futura', p_fecha_pago
      USING ERRCODE = '22023';
  END IF;

  BEGIN
    INSERT INTO public.pagos_proveedor (
      organization_id, proveedor_factura_id, fecha_pago, monto, moneda,
      tipo_cambio_usd, metodo_pago, referencia, cuenta_bancaria_id, notas,
      diferencia_cambiaria_mxn, client_request_id, created_by
    ) VALUES (
      v_org, p_factura_id, p_fecha_pago, p_monto, p_moneda::moneda,
      NULLIF(COALESCE(p_tipo_cambio_usd, 0), 0), p_metodo_pago, COALESCE(p_referencia, ''),
      p_cuenta_bancaria_id, COALESCE(p_notas, ''), p_diferencia_cambiaria_mxn,
      p_client_request_id, auth.uid()
    )
    RETURNING id INTO v_pago_id;
  END;

  v_mov_id := public._asegurar_movimiento_pago_proveedor(v_pago_id);

  RETURN jsonb_build_object('pago_id', v_pago_id, 'movimiento_id', v_mov_id, 'reintento', false);
END;
$$;

REVOKE ALL ON FUNCTION public.registrar_pago_proveedor_atomico(uuid, date, numeric, text, text, text, uuid, text, numeric, numeric, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.registrar_pago_proveedor_atomico(uuid, date, numeric, text, text, text, uuid, text, numeric, numeric, uuid) FROM anon;
GRANT EXECUTE ON FUNCTION public.registrar_pago_proveedor_atomico(uuid, date, numeric, text, text, text, uuid, text, numeric, numeric, uuid) TO authenticated, service_role;
