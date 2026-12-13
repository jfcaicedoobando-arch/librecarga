-- COM-03/06: objetos sintéticos con rollback, mismos contratos que el portal y la cotización.
BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $audit$
DECLARE
  fx record;
  cot uuid := gen_random_uuid();
  sello timestamptz;
  linea jsonb := '{"concepto":"Flete","moneda":"USD","proveedor":"Sintético","cantidad":0.5,"costo_unitario":4,"precio_venta":4,"unidad_medida":"kg"}';
  primero integer;
  orden integer[];
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('COM38');
  INSERT INTO public.cotizaciones(id, organization_id, folio, modo, tipo, estado, subtotal)
    VALUES(cot, fx.org_a, 'COM38-COT', 'Aéreo', 'Importación', 'Borrador', 2)
    RETURNING updated_at INTO sello;
  PERFORM pg_temp.as_user(fx.admin_a);
  PERFORM public.actualizar_cotizacion_costos(cot,jsonb_build_array(linea),gen_random_uuid(),sello);
  PERFORM pg_temp.assert((SELECT cantidad=0.5 AND costo_unitario*cantidad=2 FROM public.cotizacion_costos WHERE cotizacion_id=cot),
    'COM-03 persiste medio kg y dos dólares');
  SELECT updated_at INTO sello FROM public.cotizaciones WHERE id=cot;
  BEGIN
    PERFORM public.actualizar_cotizacion_costos(cot,jsonb_build_array(linea || '{"unidad_medida":"Contenedor"}'::jsonb),gen_random_uuid(),sello);
    RAISE EXCEPTION 'COM-03 se aceptó medio contenedor';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    PERFORM public.actualizar_cotizacion_costos(cot,jsonb_build_array(linea || '{"cantidad":0}'::jsonb),gen_random_uuid(),sello);
    RAISE EXCEPTION 'COM-03 se aceptó una cantidad cero';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  SELECT i INTO primero FROM generate_series(1,51) i
    ORDER BY public.portal_orden_eta(jsonb_populate_record(NULL::public.embarques,
      jsonb_build_object('estado','Confirmado','eta', CASE WHEN i=1 THEN '2030-01-03' ELSE '2030-02-04' END))), i LIMIT 1;
  PERFORM pg_temp.assert(primero=1, 'COM-06 llegada próxima en la primera página de 51');
  SELECT array_agg(i ORDER BY public.portal_orden_eta(jsonb_populate_record(NULL::public.embarques,
      jsonb_build_object('estado',estado,'eta',eta))), i) INTO orden
    FROM (VALUES(1,'Entregado','2030-01-01'),(2,'Confirmado',NULL),(3,'Confirmado','2030-06-01'),
      (4,'Entregado','2030-05-01'),(5,'Entregado',NULL),(6,'Confirmado','2030-06-01')) t(i,estado,eta);
  PERFORM pg_temp.assert(orden=ARRAY[3,6,2,4,1,5], 'COM-06 orden global con empates, nulos y cerrados');
END
$audit$;
ROLLBACK;
