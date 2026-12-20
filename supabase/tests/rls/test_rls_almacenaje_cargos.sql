-- Los cargos reales deben cuadrar sin IVA incluido en las bases ni ajustes heredados.
BEGIN;
\i supabase/tests/rls/_helpers.sql

DO $$
DECLARE
  fx record;
  cliente uuid := gen_random_uuid();
  prov uuid := gen_random_uuid();
  ag uuid := gen_random_uuid();
  tarifa uuid := gen_random_uuid();
  cot uuid;
  emb uuid;
  servicio uuid;
  solicitud uuid;
  hoy date := public.fecha_negocio_mx();
  caso integer;
  respuesta jsonb;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('ALM0200');
  INSERT INTO public.clientes(id, nombre, email, organization_id)
    VALUES (cliente, 'Cliente QA', 'alm0200@example.invalid', fx.org_a);
  INSERT INTO public.proveedores(id, organization_id, nombre, tipo)
    VALUES (prov, fx.org_a, 'Depósito QA', 'Agente de Carga');
  INSERT INTO public.costeo_agentes(id, organization_id, proveedor_id, nombre)
    VALUES (ag, fx.org_a, prov, 'Agente QA');
  INSERT INTO public.costeo_tarifas(id, organization_id, agente_id, proveedor_id, modo, flete_base,
    moneda, vigente_desde, vigente_hasta, almacenaje_unidad_cobro, almacenaje_periodicidad, minimo)
    VALUES (tarifa, fx.org_a, ag, prov, 'Almacenaje', 10, 'MXN', hoy-50, hoy+10, 'Tarima', 'Diaria', 100);
  -- 1: estancia mayor al mínimo con IVA. 2: mínimo vigente. 3: se requiere ajuste nuevo.
  FOR caso IN 1..3 LOOP
    cot := gen_random_uuid();
    INSERT INTO public.cotizaciones(id, folio, modo, tipo, organization_id, cliente_id)
      VALUES (cot, 'COT-2026-112' || caso, 'Marítimo', 'Importación', fx.org_a, cliente);
    INSERT INTO public.cotizacion_costos(organization_id, cotizacion_id, concepto, moneda, costeo_tarifa_id, precio_venta)
      VALUES (fx.org_a, cot, 'Almacenaje · Tarima', 'MXN', tarifa, 11.50);
    emb := gen_random_uuid();
    servicio := gen_random_uuid();
    solicitud := gen_random_uuid();
    INSERT INTO public.embarques(id, expediente, cliente_id, cliente_nombre, organization_id, modo, tipo, estado)
      VALUES (emb, 'ELIMP0085' || caso, cliente, 'Cliente QA', fx.org_a, 'Marítimo', 'Importación', 'Confirmado');
    INSERT INTO public.almacenaje_servicios(id, organization_id, embarque_id, tarifa_id, proveedor_id,
      cotizacion_id, fecha_ingreso_estimada, fecha_salida_estimada, unidad_cobro, periodicidad, minimo, cantidad_unidades)
      VALUES (servicio, fx.org_a, emb, tarifa, prov, cot, hoy-22, hoy-21, 'Tarima', 'Diaria', 100, 1);
    PERFORM set_config('request.jwt.claims', json_build_object('sub', fx.admin_a, 'role', 'authenticated')::text, true);
    INSERT INTO public.conceptos_costo(embarque_id, concepto, moneda, monto, proveedor_id, organization_id)
      VALUES (emb, 'Almacenaje · Tarima', 'MXN', 20, prov, fx.org_a);
    INSERT INTO public.conceptos_venta(embarque_id, descripcion, moneda, cantidad, precio_unitario, total, aplica_iva, organization_id)
      VALUES (emb, 'Almacenaje · Tarima', 'MXN', 2, 11.50, 23, true, fx.org_a);
    IF caso <> 3 THEN
      INSERT INTO public.conceptos_costo(embarque_id, concepto, moneda, monto, proveedor_id, organization_id)
        VALUES (emb, 'Ajuste a mínimo · Almacenaje', 'MXN', 80, prov, fx.org_a);
      INSERT INTO public.conceptos_venta(embarque_id, descripcion, moneda, cantidad, precio_unitario, total, aplica_iva, organization_id)
        VALUES (emb, 'Ajuste a mínimo · Almacenaje', 'MXN', 1, 92, 92, true, fx.org_a);
    END IF;

    PERFORM pg_temp.as_user(fx.admin_a);
    PERFORM public.almacenaje_confirmar_ingreso(servicio, hoy-11, solicitud);
    PERFORM public.almacenaje_confirmar_ingreso(servicio, hoy-11, solicitud);
    PERFORM pg_temp.as_postgres();
    PERFORM pg_temp.assert((SELECT count(*) = 1 FROM public.eventos_embarque WHERE embarque_id = emb
      AND tipo = 'Otro' AND descripcion = 'Ingreso confirmado en almacén proveedor'), 'Ingreso idempotente');
    UPDATE public.almacenaje_servicios SET fecha_salida_real = CASE WHEN caso = 1 THEN hoy ELSE hoy-10 END WHERE id = servicio;

    PERFORM pg_temp.as_user(fx.admin_a);
    respuesta := public.almacenaje_confirmar_cargos(servicio, solicitud);
    PERFORM pg_temp.assert((public.almacenaje_confirmar_cargos(servicio, solicitud)->>'replay')::boolean, 'Reintento de cargos');
    PERFORM pg_temp.as_postgres();
    PERFORM pg_temp.assert((respuesta->>'venta')::numeric = CASE WHEN caso = 1 THEN 138 ELSE 115 END, 'Venta calculada');
    PERFORM pg_temp.assert((respuesta->>'costo')::numeric = CASE WHEN caso = 1 THEN 120 ELSE 100 END, 'Costo calculado');
    PERFORM pg_temp.assert((SELECT sum(monto) = (respuesta->>'costo')::numeric FROM public.conceptos_costo
      WHERE embarque_id = emb AND deleted_at IS NULL), 'Costo real sin duplicar mínimo');
    PERFORM pg_temp.assert((SELECT sum(total) = (respuesta->>'venta')::numeric
      AND bool_and(aplica_iva AND total = round(cantidad * precio_unitario, 2)) FROM public.conceptos_venta
      WHERE embarque_id = emb AND deleted_at IS NULL), 'Venta antes de IVA y ajuste del mínimo');
  END LOOP;
END $$;
ROLLBACK;
