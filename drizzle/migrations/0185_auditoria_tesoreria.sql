-- Conservar firmas, permisos y validaciones de las RPC existentes.
-- Abortar la migración ante cualquier divergencia o ancla ambigua.
DO $tesoreria$
DECLARE
  cambio record;
  cuerpo text;
BEGIN
  FOR cambio IN SELECT * FROM (VALUES
    ('eliminar_pago_proveedor',
$antes$  UPDATE public.pagos_proveedor$antes$,
$despues$  -- Una devolución del remanente cierra definitivamente el anticipo.
  PERFORM 1 FROM public.anticipos_proveedor a
    JOIN public.anticipos_aplicaciones aa ON aa.anticipo_id = a.id
   WHERE aa.pago_proveedor_id = _pago_id AND aa.deleted_at IS NULL
     AND a.organization_id = v_pago.organization_id
   ORDER BY a.id FOR UPDATE OF a;
  IF EXISTS (
    SELECT 1 FROM public.anticipos_aplicaciones aa
    JOIN public.anticipos_proveedor a ON a.id = aa.anticipo_id
    WHERE aa.pago_proveedor_id = _pago_id AND aa.deleted_at IS NULL
      AND a.organization_id = v_pago.organization_id AND a.estado = 'devuelto'
  ) THEN
    RAISE EXCEPTION 'LC_ANTICIPO_DEVOLUCION_REGISTRADA: El anticipo ya tiene una devolución.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.pagos_proveedor$despues$),
    ('registrar_pago_proveedor_atomico',
$antes$  IF p_client_request_id IS NOT NULL THEN
    SELECT id INTO v_pago_id
      FROM public.pagos_proveedor
     WHERE client_request_id = p_client_request_id
       AND deleted_at IS NULL;
    IF v_pago_id IS NOT NULL THEN$antes$,
$despues$  IF p_client_request_id IS NOT NULL THEN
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
      END IF;$despues$),
    ('registrar_pago_proveedor_atomico',
$antes$  EXCEPTION WHEN unique_violation THEN
    -- Carrera con otro submit de la misma llave: el pago SÍ quedó creado.
    SELECT id INTO v_pago_id
      FROM public.pagos_proveedor
     WHERE client_request_id = p_client_request_id AND deleted_at IS NULL;
    IF v_pago_id IS NULL THEN RAISE; END IF;
    v_reintento := true;
  END;$antes$,
$despues$  END;$despues$),
    ('registrar_pago_proveedor_atomico',
$antes$  v_reintento  boolean := false;$antes$,
$despues$  -- Los reintentos idénticos retornan antes del alta.$despues$),
    ('registrar_pago_proveedor_atomico',
$antes$'reintento', v_reintento$antes$,
$despues$'reintento', false$despues$),
    ('registrar_pago_proveedor_lote',
$antes$  INSERT INTO public.pagos_proveedor_lote$antes$,
$despues$  IF v_cuenta_id IS NOT NULL AND (v_fecha >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
     AND round(v_total, 2) > public.saldo_cuenta_bancaria(v_cuenta_id) THEN
    RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: Saldo insuficiente en la cuenta seleccionada.';
  END IF;
  INSERT INTO public.pagos_proveedor_lote$despues$),
    ('registrar_pago_proveedor_lote',
$antes$    RETURN (v_cached->>'lote_id')::uuid;$antes$,
$despues$    v_lote_id := (v_cached->>'lote_id')::uuid;
    IF NOT EXISTS (
      SELECT 1 FROM public.pagos_proveedor_lote l
      WHERE l.id = v_lote_id AND l.organization_id = v_org AND l.deleted_at IS NULL
        AND ROW(l.proveedor_id, l.fecha_pago, l.moneda, l.monto_total, l.tipo_cambio_usd,
                l.metodo_pago, l.referencia, l.cuenta_bancaria_id, l.notas)
            IS NOT DISTINCT FROM
            ROW(v_proveedor_id, v_fecha, v_moneda, round(v_importe,2), v_tc,
                v_metodo, v_referencia, v_cuenta_id, v_notas)
    ) OR (
      SELECT jsonb_agg(jsonb_build_array(p.proveedor_factura_id, p.monto) ORDER BY p.proveedor_factura_id, p.monto)
      FROM public.pagos_proveedor p WHERE p.lote_id = v_lote_id AND p.deleted_at IS NULL
    ) IS DISTINCT FROM (
      SELECT jsonb_agg(jsonb_build_array(r.factura_id, round(r.monto,2)) ORDER BY r.factura_id, r.monto)
      FROM jsonb_to_recordset(p_payload->'renglones') AS r(factura_id uuid, monto numeric)
    ) THEN
      RAISE EXCEPTION 'LC_PAGO_INTENTO_DISTINTO: La solicitud ya registró un lote diferente.';
    END IF;
    RETURN v_lote_id;$despues$),
    ('actualizar_pago_proveedor_atomico',
$antes$  v_mov_id uuid;$antes$,
$despues$  v_mov_id uuid;
  v_antes numeric;$despues$),
    ('actualizar_pago_proveedor_atomico',
$antes$  -- Bloqueo de la factura$antes$,
$despues$  PERFORM 1 FROM public.cuentas_bancarias
   WHERE organization_id = v_org AND id IN (v_pago.cuenta_bancaria_id, p_cuenta_bancaria_id)
   ORDER BY id FOR UPDATE;
  IF p_cuenta_bancaria_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.cuentas_bancarias
                   WHERE id = p_cuenta_bancaria_id AND organization_id = v_org AND activa AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'LC_PAGO_CUENTA_INEXISTENTE: Selecciona una cuenta bancaria activa.';
    END IF;
    v_antes := public.saldo_cuenta_bancaria(p_cuenta_bancaria_id);
  END IF;

  -- Bloqueo de la factura$despues$),
    ('actualizar_pago_proveedor_atomico',
$antes$    v_mov_id := public._asegurar_movimiento_pago_proveedor(p_pago_id);$antes$,
$despues$    v_mov_id := public._asegurar_movimiento_pago_proveedor(p_pago_id);
    -- Evaluar el efecto neto real tras sustituir el movimiento, incluso al cambiar de moneda.
    IF public.saldo_cuenta_bancaria(p_cuenta_bancaria_id) < least(0, v_antes) THEN
      RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: La edición excede el saldo de la cuenta.';
    END IF;$despues$),
    ('registrar_anticipo_proveedor',
$antes$  INSERT INTO public.anticipos_proveedor$antes$,
$despues$  IF v_cuenta_id IS NOT NULL AND (p_fecha_anticipo >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
     AND round(p_monto, 2) > public.saldo_cuenta_bancaria(v_cuenta_id) THEN
    RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: Saldo insuficiente en la cuenta seleccionada.';
  END IF;
  INSERT INTO public.anticipos_proveedor$despues$),
    ('cancelar_traspaso_bancario',
$antes$  v_estado text;
BEGIN
  SELECT estado INTO v_estado
    FROM public.traspasos_bancarios
   WHERE id = p_traspaso_id AND deleted_at IS NULL;$antes$,
$despues$  v_estado text;
  v_origen uuid;
  v_destino uuid;
  v_lock uuid;
  v_antes numeric;
BEGIN
  SELECT estado, cuenta_origen_id, cuenta_destino_id INTO v_estado, v_origen, v_destino
    FROM public.traspasos_bancarios
   WHERE id = p_traspaso_id AND deleted_at IS NULL FOR UPDATE;$despues$),
    ('cancelar_traspaso_bancario',
$antes$  UPDATE public.bbva_movimientos$antes$,
$despues$  -- Mismo orden de bloqueo que en el alta del traspaso.
  FOR v_lock IN SELECT unnest(ARRAY[v_origen, v_destino]) ORDER BY 1 LOOP
    PERFORM public._lock_cuenta_bancaria(v_lock);
  END LOOP;
  v_antes := public.saldo_cuenta_bancaria(v_destino);
  UPDATE public.bbva_movimientos$despues$),
    ('cancelar_traspaso_bancario',
$antes$  UPDATE public.traspasos_bancarios$antes$,
$despues$  IF public.saldo_cuenta_bancaria(v_destino) < least(0, v_antes) THEN
    RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE: La cuenta destino ya utilizó los fondos del traspaso.';
  END IF;
  UPDATE public.traspasos_bancarios$despues$),
    ('ejecutar_pago_programado',
$antes$    IF p_monto > v_saldo_cuenta + 0.005 THEN$antes$,
$despues$    IF (p_fecha >= v_cuenta.fecha_saldo_inicial OR v_cuenta.fecha_saldo_inicial IS NULL)
       AND p_monto > v_saldo_cuenta + 0.005 THEN$despues$),
    ('ejecutar_pago_programado',
$antes$p_monto, 0, v_saldo_cuenta - p_monto$antes$,
$despues$p_monto, 0, CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END$despues$),
    ('ejecutar_pago_programado',
$antes$'saldo_cuenta_restante', v_saldo_cuenta - p_monto$antes$,
$despues$'saldo_cuenta_restante', CASE WHEN p_fecha < v_cuenta.fecha_saldo_inicial THEN v_saldo_cuenta ELSE v_saldo_cuenta - p_monto END$despues$),
    ('cxp_aging_proveedores',
$antes$     WHERE pf.deleted_at IS NULL$antes$,
$despues$     WHERE pf.deleted_at IS NULL
       AND NOT (pf.estado = 'Pagada' AND canon.saldo <= 0.01
                AND canon.pagado + canon.notas_credito_aplicadas > 0)$despues$),
    ('proveedor_estado_cuenta_movimientos',
$antes$    WHERE s.saldo > 0.01$antes$,
$despues$    WHERE s.saldo > 0.005$despues$)
  ) AS cambios(funcion, anterior, nuevo) LOOP
    cuerpo := replace(pg_get_functiondef(('public.' || cambio.funcion)::regproc), E'\r\n', E'\n');
    IF cardinality(string_to_array(cuerpo, cambio.anterior)) <> 2 THEN
      RAISE EXCEPTION 'Definición inesperada en % para %', cambio.funcion, cambio.anterior;
    END IF;
    EXECUTE replace(cuerpo, cambio.anterior, cambio.nuevo);
  END LOOP;
END;
$tesoreria$;
