-- Ejecutar con psql en el laboratorio pc-lc-db después de 0179.
BEGIN;
-- Fixture histórica en la transacción del laboratorio aislado. Nunca ejecutar en producción.
DO $test$
DECLARE
  u uuid;
  org uuid;
  q uuid := gen_random_uuid();
  stamp timestamptz := now();
BEGIN
  IF to_regclass('puente_test.migrations') IS NULL THEN RAISE EXCEPTION 'Se requiere el laboratorio aislado'; END IF;
  SELECT user_id,organization_id INTO STRICT u,org FROM public.organization_members m
    WHERE EXISTS (SELECT FROM public.clientes c WHERE c.organization_id=m.organization_id) AND role='admin_org' AND public.has_role(user_id,'admin_org') LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  PERFORM set_config('session_replication_role','replica',true);
  INSERT INTO public.cotizaciones(id,organization_id,cliente_id,folio,modo,tipo,estado,moneda,conceptos_venta,subtotal,autorizada_at)
  VALUES(q,org,(SELECT id FROM public.clientes WHERE organization_id=org LIMIT 1),'TEST-TC','Marítimo','Importación','Borrador','USD','[{"moneda":"USD","total":0,"cantidad":1,"precio_unitario":100}]',100,stamp);
  INSERT INTO public.cotizacion_costos(cotizacion_id,concepto,moneda,costo_unitario,cantidad,precio_venta)
  VALUES(q,'Revalidación','MXN',20,1,0);
  PERFORM set_config('session_replication_role','origin',true);
  BEGIN
    UPDATE public.cotizaciones SET estado='Enviada' WHERE id=q;
    RAISE EXCEPTION 'Envío sin TC';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'LC_COT_TC_REQUERIDO%' THEN RAISE; END IF; END;
  PERFORM set_config('session_replication_role','replica',true);
  UPDATE public.cotizaciones SET estado='Enviada' WHERE id=q;
  PERFORM set_config('session_replication_role','origin',true);
  BEGIN
    UPDATE public.cotizaciones SET estado='Aceptada' WHERE id=q;
    RAISE EXCEPTION 'Aceptación sin TC';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'LC_COT_TC_REQUERIDO%' THEN RAISE; END IF; END;
  PERFORM set_config('session_replication_role','replica',true);
  UPDATE public.cotizaciones SET estado='Aceptada' WHERE id=q;
  PERFORM set_config('session_replication_role','origin',true);
  ASSERT NOT public._cotizacion_mezcla_tc(q,'[{"moneda":"USD","total":0}]');
  ASSERT public._cotizacion_mezcla_tc(q,'[{"moneda":"USD","total":-1}]');
  ASSERT NOT has_function_privilege('anon','public.cotizacion_tc_embarque(uuid,numeric)','EXECUTE');
  PERFORM set_config('request.jwt.claim.sub',gen_random_uuid()::text,true);
  BEGIN
    PERFORM public.cotizacion_tc_embarque(q,17);
    RAISE EXCEPTION 'Escritura ajena';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM set_config('request.jwt.claim.sub',u::text,true);
  ASSERT public.cotizacion_tc_embarque(q);
  BEGIN
    PERFORM public.cotizacion_tc_embarque(q,0);
    RAISE EXCEPTION 'TC cero aceptado';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'Tipo de cambio inválido%' THEN RAISE; END IF; END;
  PERFORM public.cotizacion_tc_embarque(q,18.5);
  ASSERT NOT public.cotizacion_tc_embarque(q);
  ASSERT EXISTS(SELECT FROM public.cotizaciones WHERE id=q AND estado='Aceptada' AND subtotal=100 AND autorizada_at=stamp AND tipo_cambio_usd=18.5);
  BEGIN
    PERFORM public.cotizacion_tc_embarque(q,19);
    RAISE EXCEPTION 'Reemplazo indebido';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM NOT LIKE 'La cotización cambió%' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
