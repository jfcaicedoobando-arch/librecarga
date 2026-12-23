BEGIN;
DO $test$
DECLARE
 a uuid:=gen_random_uuid(); d text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 respuesta jsonb; rol text;
BEGIN
 FOREACH rol IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_table_privilege(rol,'public.lp_bank_pulse','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
    OR has_function_privilege(rol,'public.lp_schedule_bank_pulse()','EXECUTE')
    OR has_function_privilege(rol,'public.lp_consume_bank_pulse(text)','EXECUTE') IS DISTINCT FROM (rol='service_role')
  THEN RAISE EXCEPTION 'Privilegios del pulso incorrectos'; END IF;
 END LOOP;
 IF EXISTS(SELECT FROM public.lp_bank_pulse) THEN RAISE EXCEPTION 'El ensayo requiere una instalación sin piloto'; END IF;
 PERFORM public.lp_schedule_bank_pulse();
 INSERT INTO public.organizations(id,nombre) VALUES(a,'Ejercicio local de pulso');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,company,credential,conciliacion_2027)
 VALUES(a,'AAA010101AAA','2026-01-01','paused','laboratorio','temporal',true);
 INSERT INTO public.lp_bank_pulse(org,binding,endpoint_hash,challenge,expires_at)
 VALUES(a,sha256(convert_to('temporal','UTF8')),sha256(convert_to('local','UTF8')),decode(d,'hex'),clock_timestamp()-interval '1 second');
 IF public.lp_consume_bank_pulse(d) IS NOT NULL THEN RAISE EXCEPTION 'Permiso vencido'; END IF;
 UPDATE public.lp_bank_pulse SET expires_at=clock_timestamp()+interval '60 seconds' WHERE org=a;
 IF public.lp_consume_bank_pulse(null) IS NOT NULL OR public.lp_consume_bank_pulse('x') IS NOT NULL
    OR public.lp_consume_bank_pulse(repeat('0',64)) IS NOT NULL THEN RAISE EXCEPTION 'Permiso inválido'; END IF;
 SET LOCAL ROLE service_role;
 respuesta:=public.lp_consume_bank_pulse(d);
 IF respuesta IS DISTINCT FROM jsonb_build_object('org',a,'ids','[]'::jsonb)
    OR public.lp_consume_bank_pulse(d) IS NOT NULL THEN RAISE EXCEPTION 'Permiso ausente o reutilizable'; END IF;
 RESET ROLE;
 UPDATE public.lp_connections SET suspended=true WHERE org=a;
 UPDATE public.lp_bank_pulse SET challenge=decode(d,'hex'),expires_at=clock_timestamp()+interval '60 seconds' WHERE org=a;
 IF public.lp_consume_bank_pulse(d) IS NOT NULL THEN RAISE EXCEPTION 'Conexión suspendida'; END IF;
 UPDATE public.lp_connections SET suspended=false,state='active' WHERE org=a;
 UPDATE public.lp_bank_pulse SET challenge=decode(d,'hex'),expires_at=clock_timestamp()+interval '60 seconds' WHERE org=a;
 IF public.lp_consume_bank_pulse(d) IS NOT NULL THEN RAISE EXCEPTION 'Fuera de pausa'; END IF;
 UPDATE public.lp_connections SET state='paused',credential='renovada' WHERE org=a;
 UPDATE public.lp_bank_pulse SET challenge=decode(d,'hex'),expires_at=clock_timestamp()+interval '60 seconds' WHERE org=a;
 IF public.lp_consume_bank_pulse(d) IS NOT NULL OR EXISTS(SELECT FROM public.lp_outbox WHERE org=a)
 THEN RAISE EXCEPTION 'Cambió el enlace o se prepararon envíos'; END IF;
END $test$;
ROLLBACK;
