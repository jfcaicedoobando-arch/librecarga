-- FIN-H03: fixture aislada, incluye fallo de la segunda clave y de bitácora.
BEGIN;
INSERT INTO public.organizations(id, nombre) VALUES ('dd470000-0000-4000-8000-000000000001','Umbrales QA');
INSERT INTO auth.users(id,email) VALUES ('dd470000-0000-4000-8000-000000000002','umbrales@example.invalid');
INSERT INTO public.organization_members(organization_id,user_id,role)
VALUES ('dd470000-0000-4000-8000-000000000001','dd470000-0000-4000-8000-000000000002','admin_org');
INSERT INTO public.user_roles(user_id,role) VALUES ('dd470000-0000-4000-8000-000000000002','admin_org')
ON CONFLICT(user_id) DO UPDATE SET role = EXCLUDED.role;
CREATE FUNCTION pg_temp.fallo_de_umbral() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('test.umbral_fallo',true) = 'clave' AND NEW.clave = 'reconciliacion_varianza_critica_pct' THEN
    RAISE EXCEPTION 'fallo simulado' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fallo_de_umbral BEFORE INSERT OR UPDATE ON public.configuracion
FOR EACH ROW EXECUTE FUNCTION pg_temp.fallo_de_umbral();
CREATE FUNCTION pg_temp.fallo_de_bitacora() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('test.umbral_fallo',true) = 'bitacora' THEN
    RAISE EXCEPTION 'fallo simulado' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fallo_de_bitacora BEFORE INSERT ON public.bitacora_actividad
FOR EACH ROW EXECUTE FUNCTION pg_temp.fallo_de_bitacora();
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"dd470000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $$
DECLARE
  org CONSTANT uuid := 'dd470000-0000-4000-8000-000000000001';
  fallo text;
BEGIN
  PERFORM public.guardar_umbrales_reconciliacion(org,5,15);
  FOREACH fallo IN ARRAY ARRAY['clave','bitacora'] LOOP
    PERFORM set_config('test.umbral_fallo',fallo,true);
    BEGIN
      PERFORM public.guardar_umbrales_reconciliacion(org,20,30);
      RAISE EXCEPTION 'Se esperaba el fallo de la escritura';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    IF (SELECT array_agg(valor::text ORDER BY clave) FROM public.configuracion
      WHERE organization_id=org AND categoria='operaciones' AND clave LIKE 'reconciliacion_varianza_%') IS DISTINCT FROM ARRAY['5','15']
      THEN RAISE EXCEPTION 'Cambió el par durante el fallo'; END IF;
  END LOOP;
  PERFORM set_config('test.umbral_fallo','',true);
  PERFORM public.guardar_umbrales_reconciliacion(org,20,30);
  IF (SELECT count(*) FROM public.bitacora_actividad WHERE organization_id=org AND accion='editar_configuracion') <> 2
    THEN RAISE EXCEPTION 'Se esperaban dos guardados completos con una anotación por guardado'; END IF;
  IF (SELECT array_agg(valor::text ORDER BY clave) FROM public.configuracion WHERE organization_id=org
    AND categoria='operaciones' AND clave LIKE 'reconciliacion_varianza_%') IS DISTINCT FROM ARRAY['20','30']
    THEN RAISE EXCEPTION 'No se aplicó el nuevo par'; END IF;
  BEGIN
    PERFORM public.guardar_umbrales_reconciliacion(org,35,30);
    RAISE EXCEPTION 'Se aceptó un par inválido';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.guardar_umbrales_reconciliacion(gen_random_uuid(),1,10);
    RAISE EXCEPTION 'Se guardó fuera de la organización activa';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
