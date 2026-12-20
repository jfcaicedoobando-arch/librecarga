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

REVOKE ALL ON FUNCTION public.almacenaje_calcular_cargos(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_calcular_cargos(uuid) TO authenticated, service_role;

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

REVOKE ALL ON FUNCTION public.almacenaje_confirmar_cargos(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_confirmar_cargos(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public._almacenaje_cierre_guard()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.estado = 'Cerrado'::public.estado_embarque
     AND OLD.estado IS DISTINCT FROM NEW.estado
     AND EXISTS (
       SELECT 1 FROM public.almacenaje_servicios s
       WHERE s.embarque_id = NEW.id AND s.deleted_at IS NULL
         AND (s.fecha_ingreso_real IS NULL OR s.fecha_salida_real IS NULL OR s.cargos_confirmados_at IS NULL)
     ) THEN
    RAISE EXCEPTION 'LC_ALMACEN_CIERRE_INCOMPLETO: confirma ingreso, salida y cargos reales antes de cerrar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION public._almacenaje_cierre_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._almacenaje_cierre_guard() TO service_role;
DROP TRIGGER IF EXISTS trg_almacenaje_cierre_guard ON public.embarques;
CREATE TRIGGER trg_almacenaje_cierre_guard
  BEFORE UPDATE OF estado ON public.embarques
  FOR EACH ROW EXECUTE FUNCTION public._almacenaje_cierre_guard();
