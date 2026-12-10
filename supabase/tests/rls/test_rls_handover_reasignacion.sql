-- Reasignación desde dos lecturas del mismo coordinador y reintento tras respuesta perdida.
BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $fixture$
DECLARE
  fx record; cot uuid := gen_random_uuid(); a uuid := gen_random_uuid(); b uuid := gen_random_uuid();
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('HANDOVER-REVISION','admin_org');
  PERFORM pg_temp.seed_auth_user(a);
  PERFORM pg_temp.seed_auth_user(b);
  INSERT INTO public.organization_members(organization_id,user_id,role)
    VALUES(fx.org_a,a,'coordinador_logistico'),(fx.org_a,b,'gerente_operaciones');
  INSERT INTO public.user_roles(user_id,role) VALUES(a,'coordinador_logistico'),(b,'gerente_operaciones')
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO public.cotizaciones(id,organization_id,folio,modo,tipo,estado,subtotal,conceptos_venta)
    VALUES(cot,fx.org_a,'REASIG-1','Marítimo','Importación','Borrador',100,'[]');
  INSERT INTO public.cotizacion_handovers(organization_id,cotizacion_id) VALUES(fx.org_a,cot);
  PERFORM set_config('test.handover',jsonb_build_object('cot',cot,'a',a,'b',b,'admin',fx.admin_a,'admin_b',fx.admin_b)::text,true);
END $fixture$;
DO $test$
DECLARE
  fixture jsonb := current_setting('test.handover')::jsonb;
  cot uuid := (fixture->>'cot')::uuid; a uuid := (fixture->>'a')::uuid; b uuid := (fixture->>'b')::uuid;
  clave uuid := gen_random_uuid();
BEGIN
  PERFORM pg_temp.as_user((fixture->>'admin')::uuid);
  PERFORM public.reasignar_coordinador_handover(cot,a,clave,NULL);
  PERFORM public.reasignar_coordinador_handover(cot,a,clave,NULL);
  BEGIN
    PERFORM public.reasignar_coordinador_handover(cot,b,gen_random_uuid(),NULL);
    RAISE EXCEPTION 'El segundo lector sobrescribió una asignación posterior';
  EXCEPTION WHEN serialization_failure THEN NULL; END;
  BEGIN
    PERFORM public.reasignar_coordinador_handover(cot,b,clave,a);
    RAISE EXCEPTION 'La misma llave aceptó otro destino';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.reasignar_coordinador_handover(cot,b,gen_random_uuid(),a);
  PERFORM public.reasignar_coordinador_handover(cot,b,gen_random_uuid(),b);
  PERFORM public.reasignar_coordinador_handover(cot,a,clave,NULL);
  PERFORM pg_temp.as_user(a);
  BEGIN
    PERFORM public.reasignar_coordinador_handover(cot,a,gen_random_uuid(),b);
    RAISE EXCEPTION 'Un coordinador ordinario cambió la asignación';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  PERFORM pg_temp.as_user((fixture->>'admin_b')::uuid);
  BEGIN
    PERFORM public.reasignar_coordinador_handover(cot,a,gen_random_uuid(),b);
    RAISE EXCEPTION 'Un administrador externo cambió la asignación';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'LC_HANDOVER_NO_EXISTE:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  PERFORM pg_temp.assert((SELECT coordinador_id=b FROM public.cotizacion_handovers WHERE cotizacion_id=cot),'asignación final incorrecta');
  PERFORM pg_temp.assert((SELECT count(*)=2 FROM public.notificaciones_internas WHERE entidad_id=cot AND tipo='handover'),'debe notificar una vez por cambio');
END $test$;
ROLLBACK;
