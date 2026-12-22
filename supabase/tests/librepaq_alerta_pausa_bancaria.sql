BEGIN;
DO $test$
DECLARE
 caso record;
 empresa uuid;
 abiertas int;
BEGIN
 IF has_function_privilege('anon','public.lp_refresh_alerts(uuid)','execute')
 OR has_function_privilege('authenticated','public.lp_refresh_alerts(uuid)','execute')
 OR NOT has_function_privilege('service_role','public.lp_refresh_alerts(uuid)','execute')
 THEN RAISE EXCEPTION 'Acceso incorrecto a las alertas de plataforma'; END IF;

 FOR caso IN SELECT * FROM (VALUES
  -- La regla activa previa y la pausa convencional se mantienen.
  ('active',false,false,false,16,0,true),
  ('paused',false,false,false,16,16,false),
  ('paused',true,false,false,16,16,true),
  ('paused',true,false,false,NULL,16,true),
  ('paused',true,false,false,NULL,15,false),
  ('paused',true,false,false,15,16,false),
  ('paused',true,false,false,2,16,false),
  ('paused',true,true,false,16,16,false),
  ('paused',true,false,true,16,16,false),
  ('paused',true,false,false,30,1,false),
  ('revoked',true,false,false,16,16,false),
  ('connecting',true,false,false,16,16,false)
 ) AS t(estado,piloto,local_off,remoto_off,contacto,observacion,esperada)
 LOOP
  empresa:=gen_random_uuid();
  INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Ensayo local de alertas');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,company,credential,conciliacion_2027,
      suspended,remote_suspended,last_contact_at,observed_since)
  VALUES(empresa,'AAA010101AAA','2026-01-01',caso.estado,'laboratorio','temporal',caso.piloto,
      caso.local_off,caso.remoto_off,now()-caso.contacto*interval '1 minute',
      now()-caso.observacion*interval '1 minute');
  PERFORM public.lp_refresh_alerts(empresa);
  PERFORM public.lp_refresh_alerts(empresa);
  SELECT count(*) INTO abiertas FROM public.lp_admin_alerts
   WHERE org=empresa AND code='no_contact' AND resolved_at IS NULL;
  IF abiertas<>caso.esperada::int THEN RAISE EXCEPTION 'Alerta inesperada para %',caso; END IF;
  IF caso.esperada THEN
   UPDATE public.lp_connections SET last_contact_at=now() WHERE org=empresa;
   PERFORM public.lp_refresh_alerts(empresa);
   IF (SELECT count(*) FROM public.lp_admin_alerts WHERE org=empresa AND code='no_contact'
      AND resolved_at IS NOT NULL)<>1 THEN RAISE EXCEPTION 'Falta cierre de la alerta'; END IF;
  END IF;
  IF EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa)
    OR EXISTS(SELECT FROM public.lp_connections WHERE org=empresa AND (state<>caso.estado OR revision<>1))
    THEN RAISE EXCEPTION 'El monitoreo alteró la integración'; END IF;
 END LOOP;
END $test$;
ROLLBACK;
