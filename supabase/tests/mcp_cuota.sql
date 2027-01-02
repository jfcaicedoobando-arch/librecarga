-- Guard local de cuota general. Los datos son sintéticos y la transacción se revierte.
BEGIN;
SET LOCAL statement_timeout = '45s';
DO $auditoria$
DECLARE
  principal_org uuid := gen_random_uuid();
  other_org uuid := gen_random_uuid();
  person uuid := gen_random_uuid();
  other_person uuid := gen_random_uuid();
  other_org_person uuid := gen_random_uuid();
  issuer text := 'https://oauth.example.test';
  client text := 'cuota-mcp-auditoria';
  primary_key text := encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex');
  second_key text := encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex');
  other_person_key text := encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex');
  other_org_key text := encode(sha256(convert_to(gen_random_uuid()::text, 'UTF8')), 'hex');
  key_access uuid;
  oauth_access uuid;
  read_revision uuid := gen_random_uuid();
  main_bucket text := format('mcp:%s:%s', principal_org, person);
  other_person_bucket text := format('mcp:%s:%s', principal_org, other_person);
  other_org_bucket text := format('mcp:%s:%s', other_org, other_org_person);
  other_org_same_person_bucket text := format('mcp:%s:%s', other_org, person);
  alert_args jsonb := jsonb_build_object('nombre', 'lc_alertas_embarques', 'revision', read_revision, 'filtros', '{"soloAlertas":false}'::jsonb);
  operations_args jsonb := '{"familia":"operativa"}';
  limited jsonb := '{"error":"MCP_LIMITE","retry_after":17}';
  result jsonb;
  alert_limit jsonb;
  operations_limit jsonb;
  ag19_limit jsonb;
  oauth_limit jsonb;
  second_key_limit jsonb;
  prepare_limit jsonb;
  operation_prepare_limit jsonb;
  limiter_result jsonb;
  persisted_count integer;
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES ('public.mcp_servicio(text,text,jsonb)'),
      ('public.mcp_operacion_embarque(text,uuid,text,jsonb)')) AS rpc(firma)
    WHERE has_function_privilege('anon',firma,'EXECUTE')
       OR has_function_privilege('authenticated',firma,'EXECUTE')
       OR NOT has_function_privilege('service_role',firma,'EXECUTE')
  ) THEN RAISE EXCEPTION 'La cuota no debe cambiar los permisos de ejecución del MCP'; END IF;
  INSERT INTO public.organizations(id,nombre,rfc)
  VALUES (principal_org,'Prueba cuota MCP A','AAA010101AAA'),(other_org,'Prueba cuota MCP B','BBB010101BBB');
  INSERT INTO auth.users(id,email,raw_user_meta_data)
  VALUES (person,person||'@example.test','{"skip_auto_org":true}'),
    (other_person,other_person||'@example.test','{"skip_auto_org":true}'),
    (other_org_person,other_org_person||'@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role,created_at)
  VALUES (principal_org,person,'admin_org',now()-interval '1 day'),
    (principal_org,other_person,'admin_org',now()),(other_org,other_org_person,'admin_org',now());
  INSERT INTO public.user_roles(user_id,role) VALUES (person,'admin_org'),(other_person,'admin_org'),(other_org_person,'admin_org')
  ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
  VALUES (principal_org,'AAA010101AAA',current_date,'paused',true,principal_org::text,'local-sintetico',false,false),
    (other_org,'BBB010101BBB',current_date,'paused',true,other_org::text,'local-sintetico',false,false);
  INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
  VALUES (principal_org,person,public._mcp_perfil(principal_org,person),primary_key,true,clock_timestamp()+interval '1 hour')
  RETURNING id INTO key_access;
  INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
  VALUES (principal_org,person,public._mcp_perfil(principal_org,person),second_key,true,clock_timestamp()+interval '1 hour'),
    (principal_org,other_person,public._mcp_perfil(principal_org,other_person),other_person_key,true,clock_timestamp()+interval '1 hour'),
    (other_org,other_org_person,public._mcp_perfil(other_org,other_org_person),other_org_key,true,clock_timestamp()+interval '1 hour');
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  oauth_access := public.mcp_oauth_alta(principal_org,person,issuer,person::text,client,true,clock_timestamp()+interval '1 hour');
  INSERT INTO mcp_privado.permisos(acceso,nombres,revision,autorizado_por)
  SELECT id,ARRAY['lc_alertas_embarques','lc_mis_solicitudes'],read_revision,persona
  FROM public.mcp_accesos WHERE huella = ANY(ARRAY[primary_key,second_key,other_person_key,other_org_key]) OR id=oauth_access;
  INSERT INTO mcp_privado.facultades_embarque(acceso,permisos) VALUES (key_access,ARRAY['cerrar']);

  FOR attempt IN 1..60 LOOP
    result := CASE attempt % 3
      WHEN 1 THEN public.mcp_servicio(primary_key,'lectura',alert_args)
      WHEN 2 THEN public.mcp_operacion_embarque(primary_key,NULL,'listado',operations_args)
      ELSE public.mcp_oauth_servicio(issuer,person::text,client,true,'lectura',alert_args)
    END;
    IF result->'filas' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Llamada % debió completar su consulta: %',attempt,result; END IF;
  END LOOP;
  SELECT count INTO STRICT persisted_count FROM public.ratelimit_buckets WHERE bucket_key=main_bucket;
  IF persisted_count IS DISTINCT FROM 60 THEN RAISE EXCEPTION 'Se esperaban 60 consumos en un bucket, observados %',persisted_count; END IF;
  -- now() es estable durante la transacción. Simular 43 segundos transcurridos evita esperas reales.
  UPDATE public.ratelimit_buckets SET window_start=now()-interval '43 seconds' WHERE bucket_key=main_bucket;
  alert_limit := public.mcp_servicio(primary_key,'lectura',alert_args);
  operations_limit := public.mcp_operacion_embarque(primary_key,NULL,'listado',operations_args);
  ag19_limit := public.mcp_servicio(primary_key,'ag19_estado','{}');
  oauth_limit := public.mcp_oauth_servicio(issuer,person::text,client,true,'lectura',alert_args);
  second_key_limit := public.mcp_servicio(second_key,'lectura',alert_args);
  prepare_limit := public.mcp_servicio(primary_key,'preparar','{}');
  operation_prepare_limit := public.mcp_operacion_embarque(primary_key,NULL,'preparar','{}');
  IF alert_limit IS DISTINCT FROM limited OR operations_limit IS DISTINCT FROM limited
    OR ag19_limit IS DISTINCT FROM limited OR oauth_limit IS DISTINCT FROM limited OR second_key_limit IS DISTINCT FROM limited
  THEN RAISE EXCEPTION 'Las RPC no entregaron el mismo tiempo de espera: %',jsonb_build_array(alert_limit,operations_limit,ag19_limit,oauth_limit,second_key_limit); END IF;
  IF prepare_limit IS DISTINCT FROM limited OR operation_prepare_limit IS DISTINCT FROM limited
    OR EXISTS (SELECT FROM public.mcp_solicitudes WHERE org=principal_org)
    OR EXISTS (SELECT FROM mcp_privado.operaciones_embarque WHERE org=principal_org)
  THEN RAISE EXCEPTION 'La cuota agotada debe detener ambas rutas de preparación'; END IF;
  limiter_result := public.check_ratelimit(main_bucket,60,60);
  IF limiter_result IS DISTINCT FROM '{"ok":false,"retry_after":17}'::jsonb
  THEN RAISE EXCEPTION 'El limitador debía calcular 17 segundos, observado %',limiter_result; END IF;
  RAISE NOTICE '60 consultas completadas (20 alertas clave, 20 operaciones, 20 alertas OAuth); llamada 61 = %. Operaciones, AG19, OAuth y segunda clave = % / % / % / %. Limitador = %.',
    alert_limit,operations_limit,ag19_limit,oauth_limit,second_key_limit,limiter_result;

  result := public.mcp_servicio(other_person_key,'lectura',alert_args);
  IF result->'filas' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Otra persona recibió %',result; END IF;
  result := public.mcp_servicio(other_org_key,'lectura',alert_args);
  IF result->'filas' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'Otra organización recibió %',result; END IF;
  result := public.check_ratelimit(other_org_same_person_bucket,60,60);
  IF result IS DISTINCT FROM '{"ok":true,"retry_after":0}'::jsonb
    OR (SELECT count FROM public.ratelimit_buckets WHERE bucket_key=other_org_same_person_bucket) IS DISTINCT FROM 1
  THEN RAISE EXCEPTION 'Cambiar sólo la organización en la clave técnica debía iniciar otro contador, observado %',result; END IF;
  IF (SELECT count FROM public.ratelimit_buckets WHERE bucket_key=other_person_bucket) IS DISTINCT FROM 1
    OR (SELECT count FROM public.ratelimit_buckets WHERE bucket_key=other_org_bucket) IS DISTINCT FROM 1
  THEN RAISE EXCEPTION 'El cupo se compartió con otra persona u organización'; END IF;
  UPDATE public.ratelimit_buckets SET window_start=now()-interval '61 seconds' WHERE bucket_key=main_bucket;
  result := public.mcp_servicio(primary_key,'lectura',alert_args);
  IF result->'filas' IS DISTINCT FROM '[]'::jsonb OR (SELECT count FROM public.ratelimit_buckets WHERE bucket_key=main_bucket) IS DISTINCT FROM 1
  THEN RAISE EXCEPTION 'No se restableció la cuota al superar 60 segundos'; END IF;
  RAISE NOTICE 'Otra persona en la misma empresa y otra empresa tuvieron contadores separados. La clave técnica con la misma persona en otra empresa también inició en 1. Ventana reiniciada al simular 61 segundos.';
END $auditoria$;
ROLLBACK;
