CREATE OR REPLACE FUNCTION public.almacenaje_calcular_cargos(p_servicio_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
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
  v_costo := ROUND(GREATEST(COALESCE(s.minimo, t.minimo, 0), v_base * t.flete_base), 2);
  v_venta := ROUND(GREATEST(COALESCE(s.minimo, t.minimo, 0), v_base * v_precio_venta), 2);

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
    'minimo', COALESCE(s.minimo, t.minimo, 0),
    'costo', v_costo,
    'venta', v_venta
  );
END $$;

REVOKE ALL ON FUNCTION public.almacenaje_calcular_cargos(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.almacenaje_calcular_cargos(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.almacenaje_confirmar_cargos(p_servicio_id uuid, p_request_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  s public.almacenaje_servicios;
  c jsonb;
  v_costo_id uuid;
  v_venta_id uuid;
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

  SELECT id INTO v_costo_id FROM public.conceptos_costo
    WHERE embarque_id = s.embarque_id AND deleted_at IS NULL AND lower(btrim(concepto)) LIKE 'almacenaje%'
    ORDER BY created_at LIMIT 1 FOR UPDATE;
  SELECT id INTO v_venta_id FROM public.conceptos_venta
    WHERE embarque_id = s.embarque_id AND deleted_at IS NULL AND lower(btrim(descripcion)) LIKE 'almacenaje%'
    ORDER BY created_at LIMIT 1 FOR UPDATE;
  IF v_costo_id IS NULL OR v_venta_id IS NULL THEN
    RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_FALTANTES' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      JOIN public.proveedor_facturas pf ON pf.id = pfc.proveedor_factura_id
    WHERE pfc.concepto_costo_id = v_costo_id AND pf.deleted_at IS NULL AND pf.estado <> 'Cancelada'
  ) OR EXISTS (
    SELECT 1 FROM public.conceptos_venta
    WHERE id = v_venta_id AND (proforma_id IS NOT NULL OR estado_facturacion <> 'pendiente')
  ) THEN
    RAISE EXCEPTION 'LC_ALMACEN_CONCEPTOS_YA_DOCUMENTADOS' USING ERRCODE = 'P0001';
  END IF;

  SELECT nombre INTO v_proveedor FROM public.proveedores WHERE id = s.proveedor_id AND organization_id = s.organization_id;
  UPDATE public.conceptos_costo
     SET monto = (c->>'costo')::numeric,
         moneda = (c->>'moneda')::public.moneda,
         proveedor_id = s.proveedor_id,
         proveedor_nombre = COALESCE(v_proveedor, ''),
         updated_at = now()
   WHERE id = v_costo_id;
  UPDATE public.conceptos_venta
     SET cantidad = (c->>'cantidad_calculo')::numeric,
         precio_unitario = (c->>'tarifa_venta')::numeric,
         total = ROUND((c->>'venta')::numeric * (1 + CASE WHEN aplica_iva THEN COALESCE(tasa_iva_aplicada, 0) ELSE 0 END), 2),
         moneda = (c->>'moneda')::public.moneda,
         updated_at = now()
   WHERE id = v_venta_id;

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
