ALTER TABLE public.conceptos_costo ADD COLUMN demora_calculo_superado boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE public.conceptos_costo anterior
SET demora_calculo_superado = true
WHERE anterior.origen = 'demoras_auto' AND anterior.autorizacion_estado = 'rechazada'
  AND anterior.deleted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.conceptos_costo otra
    WHERE otra.embarque_id = anterior.embarque_id AND otra.contenedor_id = anterior.contenedor_id
      AND otra.origen = 'demoras_auto' AND otra.id <> anterior.id
      AND (otra.deleted_at IS NULL OR (otra.created_at, otra.id) > (anterior.created_at, anterior.id))
  );
--> statement-breakpoint
ALTER TABLE public.conceptos_venta ADD COLUMN demora_calculo_superado boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE public.conceptos_venta anterior
SET demora_calculo_superado = true
WHERE anterior.origen = 'demoras_auto' AND anterior.autorizacion_estado = 'rechazada'
  AND anterior.deleted_at IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.conceptos_venta otra
    WHERE otra.embarque_id = anterior.embarque_id AND otra.contenedor_id = anterior.contenedor_id
      AND otra.origen = 'demoras_auto' AND otra.id <> anterior.id
      AND (otra.deleted_at IS NULL OR (otra.created_at, otra.id) > (anterior.created_at, anterior.id))
  );
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.calcular_demoras_embarque(p_embarque_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
DECLARE
  v_embarque record;
  v_org uuid;
  v_naviera_id uuid;
  v_cond record;
  v_cond_found boolean := false;
  v_cond_id uuid;
  v_moneda_costo text := 'USD';
  v_fecha_descarga_emb date;
  v_fecha_devolucion_emb date;
  v_dias_libres_default integer := 0;
  v_contenedor record;
  v_tipo_cont_id uuid;
  v_monto_costo numeric := 0;
  v_monto_venta numeric := 0;
  v_total_costo numeric := 0;
  v_totales_costo jsonb := '{}'::jsonb;
  v_monedas_costo integer;
  v_total_venta numeric := 0;
  v_resultado jsonb := '[]'::jsonb;
  v_fecha_desc_c date;
  v_fecha_dev_c date;
  v_dias_libres_c integer;
  v_dias_puerto_c integer;
  v_dias_excedidos_c integer;
  v_bloqueados_venta jsonb;
  v_bloqueados_costo jsonb;
  v_moneda_tier text;
  v_codigo_moneda public.moneda;
  v_descripcion text;
  v_fila record;
  v_costos_vigentes uuid[] := '{}';
  v_ventas_vigentes uuid[] := '{}';
BEGIN
  -- Same SELECT audience and restrictive tenant rule as public.embarques RLS.
  -- Filter before reading the shipment or touching generated financial concepts.
  SELECT * INTO v_embarque FROM public.embarques e
  WHERE e.id = p_embarque_id AND auth.uid() IS NOT NULL
    AND (NOT public.has_role(auth.uid(), 'super_admin'::public.app_role)
         OR public.rls_tenant_scope_ok(e.organization_id))
    AND (
      ((e.organization_id = public.current_user_org_id()
        OR public.has_role(auth.uid(), 'super_admin'::public.app_role))
       AND public.has_any_role(auth.uid(), ARRAY['viewer']::public.app_role[]))
      OR (e.deleted_at IS NULL AND public.has_role(auth.uid(), 'cliente'::public.app_role)
          AND e.cliente_id IN (SELECT public.current_user_client_ids()))
      OR (public.has_role(auth.uid(), 'agente_carga'::public.app_role)
          AND e.organization_id = public.current_agente_org()
          AND e.agente_id IS NOT NULL AND e.agente_id = public.current_agente_id())
    );
  IF NOT FOUND THEN
    RETURN jsonb_build_object('error','embarque no encontrado');
  END IF;
  v_org := v_embarque.organization_id;
  IF NOT (
    EXISTS (SELECT 1 FROM public.organization_members WHERE organization_id = v_org AND user_id = auth.uid())
    OR has_role(auth.uid(),'super_admin'::app_role)
  ) THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_embarque_id::text));
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cv.id, 'descripcion', cv.descripcion,
    'estado_facturacion', cv.estado_facturacion,
    'proforma_id', cv.proforma_id
  )), '[]'::jsonb)
  INTO v_bloqueados_venta
  FROM public.conceptos_venta cv
  WHERE cv.embarque_id = p_embarque_id
    AND cv.origen = 'demoras_auto'
    AND cv.deleted_at IS NULL
    AND COALESCE(cv.estado_facturacion, 'pendiente') IN ('en_proforma','facturado');
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cc.id, 'concepto', cc.concepto,
    'estado_liquidacion', cc.estado_liquidacion
  )), '[]'::jsonb)
  INTO v_bloqueados_costo
  FROM public.conceptos_costo cc
  WHERE cc.embarque_id = p_embarque_id
    AND cc.origen = 'demoras_auto'
    AND cc.deleted_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.proveedor_facturas_conceptos pfc
      WHERE pfc.concepto_costo_id = cc.id
    );
  IF jsonb_array_length(v_bloqueados_venta) > 0 OR jsonb_array_length(v_bloqueados_costo) > 0 THEN
    RAISE EXCEPTION 'LC_DEMORAS_BLOQUEADAS: hay conceptos de demoras ya en proforma/factura/CxP'
      USING HINT = jsonb_build_object(
        'embarque_id', p_embarque_id,
        'expediente', v_embarque.expediente,
        'conceptos_venta_bloqueados', v_bloqueados_venta,
        'conceptos_costo_bloqueados', v_bloqueados_costo
      )::text;
  END IF;
  SELECT n.id INTO v_naviera_id FROM public.navieras n
  WHERE lower(n.name) = lower(v_embarque.naviera) LIMIT 1;
  SELECT min(fecha)::date INTO v_fecha_descarga_emb FROM public.eventos_embarque
  WHERE embarque_id = p_embarque_id AND tipo = 'Descarga' AND deleted_at IS NULL;
  SELECT max(fecha)::date INTO v_fecha_devolucion_emb FROM public.eventos_embarque
  WHERE embarque_id = p_embarque_id AND tipo = 'Entrega' AND deleted_at IS NULL;
  IF v_naviera_id IS NOT NULL THEN
    SELECT * INTO v_cond FROM public.costeo_navieras_condiciones
    WHERE organization_id = v_org AND naviera_id = v_naviera_id LIMIT 1;
    IF FOUND THEN
      v_cond_found := true;
      v_cond_id := v_cond.id;
      v_dias_libres_default := COALESCE(v_cond.dias_libres_demoras_default, 0);
      v_moneda_costo := COALESCE(v_cond.moneda_demoras, 'USD');
    END IF;
  END IF;
  FOR v_contenedor IN
    SELECT * FROM public.embarque_contenedores
    WHERE embarque_id = p_embarque_id AND deleted_at IS NULL
    ORDER BY orden
  LOOP
    SELECT id INTO v_tipo_cont_id FROM public.tipos_contenedor
    WHERE lower(code) = lower(v_contenedor.tipo_contenedor) OR lower(name) = lower(v_contenedor.tipo_contenedor)
    LIMIT 1;
    v_fecha_desc_c := COALESCE(v_contenedor.fecha_descarga, v_fecha_descarga_emb);
    v_fecha_dev_c := COALESCE(v_contenedor.fecha_devolucion, v_fecha_devolucion_emb);
    v_dias_libres_c := COALESCE(v_contenedor.dias_libres_override, v_dias_libres_default);
    v_dias_puerto_c := 0;
    v_dias_excedidos_c := 0;
    IF v_fecha_desc_c IS NOT NULL AND v_fecha_dev_c IS NOT NULL THEN
      v_dias_puerto_c := GREATEST(0, v_fecha_dev_c - v_fecha_desc_c);
      v_dias_excedidos_c := GREATEST(0, v_dias_puerto_c - v_dias_libres_c);
    END IF;
    -- Delegar cálculo de montos al helper privado.
    SELECT m.monto_costo, m.moneda_costo, m.monto_venta
      INTO v_monto_costo, v_moneda_tier, v_monto_venta
    FROM public._calcular_demoras_montos_contenedor(
      CASE WHEN v_cond_found THEN v_cond_id ELSE NULL END,
      v_org,
      v_tipo_cont_id,
      v_dias_excedidos_c,
      v_moneda_costo
    ) m;
    v_descripcion := format('Demoras %s %s — contenedor %s', v_dias_excedidos_c,
      CASE WHEN v_dias_excedidos_c = 1 THEN 'día' ELSE 'días' END,
      COALESCE(NULLIF(v_contenedor.numero_contenedor,''), v_contenedor.orden::text));
    IF v_monto_costo > 0 THEN
      v_codigo_moneda := COALESCE(v_moneda_tier,'USD')::public.moneda;
      SELECT id, deleted_at, monto, moneda, concepto, proveedor_nombre INTO v_fila
      FROM public.conceptos_costo
      WHERE embarque_id = p_embarque_id AND contenedor_id = v_contenedor.id AND origen = 'demoras_auto'
        AND (deleted_at IS NULL OR (autorizacion_estado = 'rechazada' AND NOT demora_calculo_superado))
      ORDER BY (deleted_at IS NULL) DESC, created_at DESC, id DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND OR (v_fila.deleted_at IS NOT NULL AND
          (v_fila.monto IS DISTINCT FROM v_monto_costo OR v_fila.moneda IS DISTINCT FROM v_codigo_moneda)) THEN
        INSERT INTO public.conceptos_costo (
          embarque_id, organization_id, proveedor_nombre, concepto,
          monto, moneda, estado_liquidacion, contenedor_id, origen
        ) VALUES (
          p_embarque_id, v_org, COALESCE(v_embarque.naviera,'Naviera'),
          v_descripcion,
          v_monto_costo, v_codigo_moneda, 'Pendiente'::estado_liquidacion, v_contenedor.id, 'demoras_auto'
        ) RETURNING id INTO v_fila.id;
      ELSIF v_fila.deleted_at IS NULL AND (v_fila.monto, v_fila.moneda, v_fila.concepto, v_fila.proveedor_nombre)
          IS DISTINCT FROM (v_monto_costo, v_codigo_moneda, v_descripcion, COALESCE(v_embarque.naviera,'Naviera')) THEN
        UPDATE public.conceptos_costo SET monto = v_monto_costo, moneda = v_codigo_moneda,
          concepto = v_descripcion, proveedor_nombre = COALESCE(v_embarque.naviera,'Naviera') WHERE id = v_fila.id;
      END IF;
      v_costos_vigentes := array_append(v_costos_vigentes, v_fila.id);
      v_totales_costo := jsonb_set(v_totales_costo, ARRAY[v_moneda_tier],
        to_jsonb(COALESCE((v_totales_costo->>v_moneda_tier)::numeric, 0) + v_monto_costo));
    END IF;
    IF v_monto_venta > 0 THEN
      v_codigo_moneda := 'USD'::public.moneda;
      SELECT id, deleted_at, total, moneda, descripcion, precio_unitario INTO v_fila
      FROM public.conceptos_venta
      WHERE embarque_id = p_embarque_id AND contenedor_id = v_contenedor.id AND origen = 'demoras_auto'
        AND (deleted_at IS NULL OR (autorizacion_estado = 'rechazada' AND NOT demora_calculo_superado))
      ORDER BY (deleted_at IS NULL) DESC, created_at DESC, id DESC LIMIT 1 FOR UPDATE;
      IF NOT FOUND OR (v_fila.deleted_at IS NOT NULL AND
          (v_fila.total IS DISTINCT FROM v_monto_venta OR v_fila.moneda IS DISTINCT FROM v_codigo_moneda)) THEN
        INSERT INTO public.conceptos_venta (
          embarque_id, organization_id, descripcion, cantidad,
          precio_unitario, moneda, total, aplica_iva, contenedor_id, origen
        ) VALUES (
          p_embarque_id, v_org,
          v_descripcion,
          1, v_monto_venta, 'USD'::moneda, v_monto_venta, true, v_contenedor.id, 'demoras_auto'
        ) RETURNING id INTO v_fila.id;
      ELSIF v_fila.deleted_at IS NULL AND (v_fila.total, v_fila.moneda, v_fila.descripcion, v_fila.precio_unitario)
          IS DISTINCT FROM (v_monto_venta, v_codigo_moneda, v_descripcion, v_monto_venta) THEN
        UPDATE public.conceptos_venta SET total = v_monto_venta, moneda = v_codigo_moneda,
          descripcion = v_descripcion, precio_unitario = v_monto_venta WHERE id = v_fila.id;
      END IF;
      v_ventas_vigentes := array_append(v_ventas_vigentes, v_fila.id);
      v_total_venta := v_total_venta + v_monto_venta;
    END IF;
    v_resultado := v_resultado || jsonb_build_object(
      'contenedor_id', v_contenedor.id,
      'numero_contenedor', v_contenedor.numero_contenedor,
      'tipo_contenedor', v_contenedor.tipo_contenedor,
      'fecha_descarga', v_fecha_desc_c,
      'fecha_devolucion', v_fecha_dev_c,
      'dias_libres', v_dias_libres_c,
      'dias_en_puerto', v_dias_puerto_c,
      'dias_excedidos', v_dias_excedidos_c,
      'monto_costo', v_monto_costo,
      'moneda_costo', COALESCE(v_moneda_tier,'USD'),
      'monto_venta_usd', v_monto_venta
    );
  END LOOP;
  UPDATE public.conceptos_costo
  SET demora_calculo_superado = true, deleted_by = CASE WHEN deleted_at IS NULL THEN auth.uid() ELSE deleted_by END,
      deleted_at = COALESCE(deleted_at, now())
  WHERE embarque_id = p_embarque_id AND origen = 'demoras_auto' AND NOT demora_calculo_superado
    AND (deleted_at IS NULL OR autorizacion_estado = 'rechazada') AND id <> ALL(v_costos_vigentes);
  UPDATE public.conceptos_venta
  SET demora_calculo_superado = true, deleted_by = CASE WHEN deleted_at IS NULL THEN auth.uid() ELSE deleted_by END,
      deleted_at = COALESCE(deleted_at, now())
  WHERE embarque_id = p_embarque_id AND origen = 'demoras_auto' AND NOT demora_calculo_superado
    AND (deleted_at IS NULL OR autorizacion_estado = 'rechazada') AND id <> ALL(v_ventas_vigentes);
  -- El total escalar sólo existe si todos los cargos tienen la misma moneda.
  -- Tabuladores independientes siguen siendo válidos, sin sumar sus nominales.
  SELECT COUNT(*) INTO v_monedas_costo FROM jsonb_each(v_totales_costo);
  IF v_monedas_costo = 1 THEN
    SELECT key, value::numeric INTO v_moneda_costo, v_total_costo
    FROM jsonb_each_text(v_totales_costo);
  ELSIF v_monedas_costo > 1 THEN
    v_moneda_costo := NULL;
    v_total_costo := NULL;
  END IF;
  RETURN jsonb_build_object(
    'embarque_id', p_embarque_id,
    'fecha_descarga_embarque', v_fecha_descarga_emb,
    'fecha_devolucion_embarque', v_fecha_devolucion_emb,
    'dias_libres_default', v_dias_libres_default,
    'total_costo', v_total_costo,
    'totales_costo_por_moneda', v_totales_costo,
    'moneda_costo', v_moneda_costo,
    'total_venta_usd', v_total_venta,
    'contenedores', v_resultado
  );
END;
$$;

--> statement-breakpoint
-- El recálculo DEFINER administra exclusivamente esta marca de generación.
CREATE FUNCTION public._demora_guardar_generacion() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path TO pg_catalog AS $$
BEGIN
  IF current_user IN ('authenticated','anon') AND
      (CASE WHEN TG_OP = 'INSERT' THEN NEW.demora_calculo_superado
           ELSE NEW.demora_calculo_superado IS DISTINCT FROM OLD.demora_calculo_superado END) THEN
    RAISE EXCEPTION 'La generación se mantiene durante el recálculo de demoras' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._demora_guardar_generacion() FROM PUBLIC, anon, authenticated, service_role;
--> statement-breakpoint
CREATE TRIGGER demora_generacion_costo BEFORE INSERT OR UPDATE OF demora_calculo_superado ON public.conceptos_costo
FOR EACH ROW EXECUTE FUNCTION public._demora_guardar_generacion();
--> statement-breakpoint
CREATE TRIGGER demora_generacion_venta BEFORE INSERT OR UPDATE OF demora_calculo_superado ON public.conceptos_venta
FOR EACH ROW EXECUTE FUNCTION public._demora_guardar_generacion();
