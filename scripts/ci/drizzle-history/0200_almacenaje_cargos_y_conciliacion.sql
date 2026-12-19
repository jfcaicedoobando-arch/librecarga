CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_ingreso(p_servicio_id uuid, p_fecha date, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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
    VALUES (s.organization_id, s.embarque_id, 'Otro', 'Ingreso confirmado en almacén proveedor', p_fecha::timestamptz);
  PERFORM public.registrar_bitacora(
    'embarques', 'almacenaje_ingreso_confirmado', s.embarque_id, '',
    jsonb_build_object('servicio_id', s.id, 'fecha_ingreso', p_fecha), s.organization_id, auth.uid()
  );
  RETURN jsonb_build_object('id', s.id, 'fecha_ingreso_real', p_fecha, 'replay', false);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_cargos(p_servicio_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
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

  -- Una sola base y a lo sumo un ajuste generado de cada lado.
  -- No elegir una partida arbitraria cuando haya más de una candidata.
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

  -- Los importes de conceptos_venta son bases. El IVA se calcula al facturar.
  cantidad_real := (c->>'cantidad_calculo')::numeric;
  moneda_real := (c->>'moneda')::public.moneda;
  costo_base := round(cantidad_real * (c->>'tarifa_costo')::numeric, 2);
  venta_base := round(cantidad_real * (c->>'tarifa_venta')::numeric, 2);
  delta_c := (c->>'costo')::numeric - costo_base;
  delta_v := (c->>'venta')::numeric - venta_base;
  SELECT nombre INTO v_proveedor FROM public.proveedores WHERE id = s.proveedor_id AND organization_id = s.organization_id;
  UPDATE public.conceptos_costo
     SET monto = CASE WHEN id = base_c.id THEN costo_base ELSE delta_c END,
         moneda = moneda_real, proveedor_id = s.proveedor_id, proveedor_nombre = COALESCE(v_proveedor, ''),
         updated_at = now()
   WHERE id IN (base_c.id, ajuste_c);
  UPDATE public.conceptos_venta
     SET cantidad = CASE WHEN id = base_v.id THEN cantidad_real ELSE 1 END,
         precio_unitario = CASE WHEN id = base_v.id THEN (c->>'tarifa_venta')::numeric ELSE delta_v END,
         total = CASE WHEN id = base_v.id THEN venta_base ELSE delta_v END,
         moneda = moneda_real, updated_at = now()
   WHERE id IN (base_v.id, ajuste_v);

  IF ajuste_c IS NULL AND delta_c > 0 THEN
    INSERT INTO public.conceptos_costo
      (organization_id, embarque_id, concepto, proveedor_id, proveedor_nombre, moneda, monto, tasa_iva_aplicada)
    VALUES (s.organization_id, s.embarque_id, ajuste, s.proveedor_id, COALESCE(v_proveedor, ''), moneda_real,
            delta_c, base_c.tasa_iva_aplicada);
  END IF;
  IF ajuste_v IS NULL AND delta_v > 0 THEN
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
CREATE OR REPLACE FUNCTION public.assert_movimiento_pago_consistente()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_tol numeric := 0; -- MNY P1.3: tolerancia según la MONEDA del movimiento
BEGIN
  IF NEW.pago_proveedor_id IS NOT NULL OR NEW.pago_proveedor_lote_id IS NOT NULL THEN
    -- BEFORE se ejecuta antes del WITH CHECK de RLS. Validar el ámbito antes
    -- de consultar clasificaciones que el caller podría no poder leer.
    -- role/session_user conservan el caller SQL aun dentro de SECURITY DEFINER;
    -- current_user aquí sería el owner y no sirve para reconocer llamadas internas.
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
    SELECT organization_id, moneda::text, COALESCE(monto,0), cuenta_bancaria_id, forma_pago
      INTO v_pago_org, v_pago_moneda, v_pago_monto, v_cuenta_cobro, v_forma_cobro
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
      RAISE EXCEPTION 'LC_MOVIMIENTO_DIVISA_MISMATCH: la moneda del pago (%) no coincide con la cuenta bancaria (%)',
        v_pago_moneda, v_cuenta_moneda
        USING ERRCODE = 'P0001';
    END IF;

    IF v_cuenta_cobro IS NOT NULL AND v_cuenta_cobro IS DISTINCT FROM NEW.cuenta_bancaria_id THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_CUENTA_COBRO: el cobro corresponde a otra cuenta bancaria'
        USING ERRCODE = 'P0001';
    END IF;
    IF NEW.cuenta_bancaria_id IS NOT NULL AND lower(btrim(v_forma_cobro)) IN ('01', 'efectivo') THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_COBRO_EFECTIVO: un cobro en efectivo no es un depósito bancario'
        USING ERRCODE = 'P0001';
    END IF;

    -- N5: un cobro de cliente entra a la cuenta (abono), nunca sale.
    IF COALESCE(NEW.abono, 0) <= 0 OR COALESCE(NEW.cargo, 0) <> 0 THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_COBRO: un cobro de cliente sólo puede vincularse a un depósito (abono) en la cuenta, no a un cargo'
        USING ERRCODE = 'P0001';
    END IF;

    -- N11: cobro ⇒ abono en la cuenta.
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

    -- AUD99/121: la clasificación es inmutable desde INSERT. No necesita
    -- locks cruzados ni escrituras al pago para impedir carreras de reclasificación.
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

    -- AUD42: comparar en la moneda de la cuenta, igual que _asegurar_movimiento_pago_proveedor.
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

    -- N5: un pago a proveedor sale de la cuenta (cargo), nunca entra.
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

    -- Una composición histórica cruzada se rechaza por ámbito, sin revelar
    -- si sus miembros inaccesibles son pagos o ajustes.
    IF EXISTS (SELECT 1 FROM public.pagos_proveedor p
               WHERE p.lote_id = NEW.pago_proveedor_lote_id
                 AND p.organization_id IS DISTINCT FROM NEW.organization_id) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_ORG_MISMATCH: el lote contiene registros de otra organización'
        USING ERRCODE = 'P0001';
    END IF;

    -- No convertir una composición histórica inconsistente en dinero nuevo.
    -- El guard de pagos impide agregar o mover ajustes a lotes desde este forward.
    IF EXISTS (SELECT 1 FROM public.pagos_proveedor p
               WHERE p.lote_id = NEW.pago_proveedor_lote_id
                 AND p.organization_id = NEW.organization_id AND p.es_ajuste) THEN
      RAISE EXCEPTION 'LC_MOVIMIENTO_AJUSTE_NO_MONETARIO: un lote con ajustes no monetarios no puede vincularse a un movimiento bancario'
        USING ERRCODE = 'P0001';
    END IF;

    -- N5: el lote de pago a proveedores también es salida de dinero.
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

    -- N5: el lote de cobro a clientes entra a la cuenta.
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

    -- MNY P1.1 (lote anticipos): la DEVOLUCIÓN de un anticipo sí es un abono
    -- (el proveedor regresa el dinero). Se acepta sólo como devolución genuina:
    -- anticipo en estado `devuelto`, hash de devolución esperado y abono igual
    -- al monto_devuelto. El anticipo ORIGINAL sigue exigiendo cargo.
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
      -- N5: el anticipo a proveedor es salida de dinero.
      IF COALESCE(NEW.cargo, 0) <= 0 OR COALESCE(NEW.abono, 0) <> 0 THEN
        RAISE EXCEPTION 'LC_MOVIMIENTO_SENTIDO_PAGO: un anticipo a proveedor sólo puede vincularse a un retiro (cargo) de la cuenta, no a un abono'
          USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;
