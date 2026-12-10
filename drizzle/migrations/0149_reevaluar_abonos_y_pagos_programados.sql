-- RF-002. Respeta identidad, firma, ACL y abonos previamente confirmados.
CREATE OR REPLACE FUNCTION public.asegurar_movimiento_cobro_factura(p_pago_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_pago pagos_factura%ROWTYPE;
  v_moneda_cuenta text;
  v_activa boolean;
  v_concepto text;
  v_abono numeric;
  v_mov_id uuid;
BEGIN
  SELECT * INTO v_pago FROM public.pagos_factura
   WHERE id = p_pago_id AND deleted_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'LC_PAGO_NO_ENCONTRADO: el cobro no existe o fue eliminado'
      USING ERRCODE = '22023';
  END IF;
  PERFORM public._assert_writer(v_pago.organization_id);
  IF v_pago.cuenta_bancaria_id IS NULL THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'sin_cuenta_bancaria');
  END IF;
  IF public.pago_rep_anulado(v_pago.estado_rep) THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'pago_anulado');
  END IF;
  SELECT id INTO v_mov_id FROM public.bbva_movimientos
   WHERE deleted_at IS NULL
     AND (pago_factura_id = p_pago_id OR hash_dedupe = 'cobro-' || p_pago_id::text)
   LIMIT 1;
  IF v_mov_id IS NOT NULL THEN
    RETURN jsonb_build_object('creado', false, 'motivo', 'ya_existe', 'movimiento_id', v_mov_id);
  END IF;
  -- La repetición ya conciliada sale arriba. Un abono nuevo debe bloquear una cuenta vigente.
  SELECT cb.moneda::text, cb.activa INTO v_moneda_cuenta, v_activa
    FROM public.cuentas_bancarias cb
   WHERE cb.id = v_pago.cuenta_bancaria_id
     AND cb.organization_id = v_pago.organization_id
     AND cb.deleted_at IS NULL
   FOR UPDATE;
  IF v_moneda_cuenta IS NULL THEN
    RAISE EXCEPTION 'LC_CUENTA_NO_ENCONTRADA: la cuenta bancaria del cobro no existe en esta organización'
      USING ERRCODE = '22023';
  END IF;
  IF v_activa IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION 'LC_COBRO_CUENTA_INACTIVA: la cuenta del cobro está inactiva. Selecciona una cuenta vigente.'
      USING ERRCODE = '23514';
  END IF;
  IF v_moneda_cuenta <> v_pago.moneda::text AND COALESCE(v_pago.tipo_cambio, 0) <= 0 THEN
    RAISE EXCEPTION 'LC_PAGO_TC_REQUERIDO: captura el tipo de cambio del cobro para abonarlo en una cuenta en %', v_moneda_cuenta
      USING ERRCODE = '22023';
  END IF;
  -- MNY-NEW-06: el tipo de cambio capturado son PESOS POR DIVISA, así que un
  -- cruce entre dos divisas extranjeras distintas (USD<->EUR) no tiene
  -- conversión canónica. Antes caía en `ELSE v_pago.monto` e insertaba un abono
  -- nominal 1:1. Ahora falla cerrado.
  IF v_pago.moneda::text <> 'MXN'
     AND v_moneda_cuenta <> 'MXN'
     AND v_moneda_cuenta <> v_pago.moneda::text THEN
    RAISE EXCEPTION 'LC_PAGO_CRUCE_NO_SOPORTADO: no se puede abonar un cobro en % a una cuenta en %; usa una cuenta en MXN o en la misma divisa', v_pago.moneda::text, v_moneda_cuenta
      USING ERRCODE = '22023';
  END IF;
  v_abono := CASE
    WHEN v_moneda_cuenta = v_pago.moneda::text THEN v_pago.monto
    WHEN v_pago.moneda::text <> 'MXN' AND v_moneda_cuenta = 'MXN' THEN v_pago.monto * v_pago.tipo_cambio
    ELSE v_pago.monto / v_pago.tipo_cambio
  END;
  SELECT 'Cobro factura ' || COALESCE(f.numero, 's/folio') || ' — ' || COALESCE(f.cliente_nombre, 'cliente')
    INTO v_concepto
    FROM public.facturas f WHERE f.id = v_pago.factura_id;
  INSERT INTO public.bbva_movimientos (
    organization_id, cuenta_bancaria_id, fecha, concepto, referencia,
    cargo, abono, hash_dedupe, estado_conciliacion, pago_factura_id,
    conciliado_por, conciliado_at, importado_por
  ) VALUES (
    v_pago.organization_id, v_pago.cuenta_bancaria_id, v_pago.fecha_pago,
    COALESCE(v_concepto, 'Cobro de factura'), COALESCE(v_pago.referencia, ''),
    0, v_abono, 'cobro-' || p_pago_id::text, 'Conciliado', p_pago_id,
    auth.uid(), now(), auth.uid()
  )
  ON CONFLICT (cuenta_bancaria_id, hash_dedupe) WHERE deleted_at IS NULL
  DO NOTHING
  RETURNING id INTO v_mov_id;
  IF v_mov_id IS NULL THEN
    SELECT id INTO v_mov_id FROM public.bbva_movimientos
     WHERE cuenta_bancaria_id = v_pago.cuenta_bancaria_id
       AND hash_dedupe = 'cobro-' || p_pago_id::text
       AND deleted_at IS NULL
     LIMIT 1;
    RETURN jsonb_build_object('creado', false, 'motivo', 'ya_existe', 'movimiento_id', v_mov_id);
  END IF;
  PERFORM public.registrar_bitacora(
    'tesoreria', 'crear_movimiento_bancario_cobro', v_mov_id,
    COALESCE(v_concepto, ''),
    jsonb_build_object('pago_factura_id', p_pago_id, 'abono', v_abono,
                       'cuenta_bancaria_id', v_pago.cuenta_bancaria_id),
    v_pago.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('creado', true, 'movimiento_id', v_mov_id, 'abono', v_abono);
END;
$$;

CREATE OR REPLACE FUNCTION public.ejecutar_pago_programado(p_factura_id uuid, p_cuenta_bancaria_id uuid, p_fecha date, p_monto numeric, p_metodo_pago text DEFAULT 'Transferencia'::text, p_referencia text DEFAULT ''::text, p_request_id uuid DEFAULT NULL::uuid, p_tipo_cambio numeric DEFAULT NULL::numeric) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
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

CREATE OR REPLACE FUNCTION public.registrar_pago_cliente_lote(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
    -- RF-001: la huella prueba la identidad de la solicitud, no la vigencia
    -- del lote ni la de cada cobro. No restaurar un abono revertido.
    PERFORM 1 FROM public.pagos_factura_lote l
     WHERE l.id = (v_cached->>'lote_id')::uuid AND l.organization_id = v_org
       AND l.cliente_id = v_cliente_id AND l.created_by = v_uid AND l.deleted_at IS NULL
     FOR UPDATE;
    IF NOT FOUND OR COALESCE(jsonb_array_length(v_cached->'pagos'), 0) < 2 THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_REVERTIDO: Este lote ya no está vigente. Revisa el historial de cobros.'
        USING ERRCODE = '22023';
    END IF;
    PERFORM 1
      FROM public.pagos_factura p
      JOIN jsonb_array_elements(v_cached->'pagos') r
        ON p.id = (r->>'pago_id')::uuid AND p.factura_id = (r->>'factura_id')::uuid
     WHERE p.lote_id = (v_cached->>'lote_id')::uuid AND p.organization_id = v_org
       AND p.deleted_at IS NULL AND NOT public.pago_rep_anulado(p.estado_rep)
     ORDER BY p.id FOR UPDATE OF p;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    IF v_n <> jsonb_array_length(v_cached->'pagos') THEN
      RAISE EXCEPTION 'LC_COBRO_LOTE_REVERTIDO: Uno de los pagos del lote ya no está vigente. Revisa el historial de cobros.'
        USING ERRCODE = '22023';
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
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.registrar_pago_factura_atomico(p_factura_id uuid, p_fecha_pago date, p_monto numeric, p_moneda text, p_tipo_cambio numeric, p_monto_aplicado_factura numeric, p_forma_pago text, p_referencia text DEFAULT ''::text, p_notas text DEFAULT ''::text, p_diferencia_cambiaria_mxn numeric DEFAULT 0, p_cuenta_bancaria_id uuid DEFAULT NULL::uuid, p_client_request_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_org uuid;
  v_pago_id uuid;
  v_res jsonb;
  v_mov text := 'no_aplica';
  v_mov_id uuid;
  v_reintento boolean := false;
BEGIN
  -- D2: idempotencia por client_request_id. Un reintento de red devuelve el
  -- cobro existente y REPARA su movimiento bancario; nunca 23505.
  IF p_client_request_id IS NOT NULL THEN
    SELECT id INTO v_pago_id FROM public.pagos_factura
     WHERE client_request_id = p_client_request_id;
    IF v_pago_id IS NOT NULL THEN
      v_reintento := true;
      PERFORM public._assert_pago_factura_mismo_payload(
        v_pago_id, p_factura_id, p_fecha_pago, p_monto, p_moneda, p_tipo_cambio,
        p_monto_aplicado_factura, p_forma_pago, p_cuenta_bancaria_id);
    END IF;
  END IF;
  IF v_pago_id IS NULL THEN
    SELECT organization_id INTO v_org FROM public.facturas
     WHERE id = p_factura_id AND deleted_at IS NULL;
    IF v_org IS NULL THEN
      RAISE EXCEPTION 'LC_FACTURA_NO_ENCONTRADA: la factura no existe o fue eliminada'
        USING ERRCODE = 'P0002';
    END IF;
    BEGIN
      INSERT INTO public.pagos_factura (
        organization_id, factura_id, fecha_pago, monto, moneda, tipo_cambio,
        monto_aplicado_factura, forma_pago, referencia, notas,
        diferencia_cambiaria_mxn, cuenta_bancaria_id, client_request_id, created_by
      ) VALUES (
        v_org, p_factura_id, p_fecha_pago, p_monto, p_moneda::moneda,
        COALESCE(p_tipo_cambio, 1), p_monto_aplicado_factura, p_forma_pago,
        COALESCE(p_referencia, ''), COALESCE(p_notas, ''),
        COALESCE(p_diferencia_cambiaria_mxn, 0), p_cuenta_bancaria_id,
        p_client_request_id, auth.uid()
      ) RETURNING id INTO v_pago_id;
    EXCEPTION WHEN unique_violation THEN
      SELECT id INTO v_pago_id FROM public.pagos_factura
       WHERE client_request_id = p_client_request_id;
      IF v_pago_id IS NULL THEN RAISE; END IF;
      v_reintento := true;
      PERFORM public._assert_pago_factura_mismo_payload(
        v_pago_id, p_factura_id, p_fecha_pago, p_monto, p_moneda, p_tipo_cambio,
        p_monto_aplicado_factura, p_forma_pago, p_cuenta_bancaria_id);
    END;
  END IF;
  -- RF-001: la llave sigue siendo única tras la baja lógica. Una recuperación
  -- no vuelve a aplicar el depósito ni intenta reparar un abono anulado.
  IF v_reintento THEN
    PERFORM 1 FROM public.pagos_factura
     WHERE id = v_pago_id AND deleted_at IS NULL AND NOT public.pago_rep_anulado(estado_rep)
     FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'LC_COBRO_REVERTIDO: El cobro original ya no está vigente. Revisa el historial de pagos.'
        USING ERRCODE = '22023';
    END IF;
  END IF;
  -- El abono bancario vive en la MISMA transacción que el cobro: si no se
  -- puede registrar, el cobro tampoco se persiste (antes quedaba huérfano).
  SELECT cuenta_bancaria_id INTO p_cuenta_bancaria_id
    FROM public.pagos_factura WHERE id = v_pago_id;
  IF p_cuenta_bancaria_id IS NOT NULL THEN
    v_res := public.asegurar_movimiento_cobro_factura(v_pago_id);
    v_mov_id := NULLIF(v_res->>'movimiento_id', '')::uuid;
    IF (v_res->>'creado')::boolean IS TRUE OR v_res->>'motivo' = 'ya_existe' THEN
      v_mov := 'creado';
    ELSIF v_res->>'motivo' = 'pago_anulado' THEN
      v_mov := 'no_aplica';
    ELSE
      RAISE EXCEPTION 'LC_COBRO_MOVIMIENTO_FALLIDO: no se pudo registrar el abono bancario del cobro (%)',
        COALESCE(v_res->>'motivo', 'motivo desconocido') USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'pago_id', v_pago_id, 'movimiento_bancario', v_mov,
    'movimiento_id', v_mov_id, 'reintento', v_reintento);
END;
$$;
