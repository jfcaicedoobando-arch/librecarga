BEGIN;
DO $test$
DECLARE rol text; token text:='lp1_'||repeat('7a',32);
  digest text:=encode(sha256(convert_to(token,'UTF8')),'hex');
BEGIN
 FOREACH rol IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_function_privilege(rol,'public.lp_cron_authorized(text)','EXECUTE') IS DISTINCT FROM (rol='service_role')
    THEN RAISE EXCEPTION 'Acceso al verificador incorrecto'; END IF;
 END LOOP;
 IF public.lp_cron_authorized(NULL) IS NOT FALSE OR public.lp_cron_authorized('x') IS NOT FALSE
    THEN RAISE EXCEPTION 'Se aceptó una huella inválida'; END IF;
 -- Usar una instalación de prueba sin programador activo.
 IF to_regclass('vault.decrypted_secrets') IS NULL THEN
  IF public.lp_cron_authorized(digest) IS NOT FALSE THEN RAISE EXCEPTION 'Aceptó una clave sin Vault'; END IF;
  RETURN;
 END IF;
 IF EXISTS(SELECT FROM vault.secrets WHERE name='librepaq_cron_secret')
   THEN RAISE EXCEPTION 'Se requiere un Vault de prueba sin configurar'; END IF;
 IF public.lp_cron_authorized(digest) IS NOT FALSE THEN RAISE EXCEPTION 'Aceptó una clave ausente'; END IF;
 PERFORM vault.create_secret(token,'librepaq_cron_secret');
 SET LOCAL ROLE service_role;
 IF public.lp_cron_authorized(digest) IS NOT TRUE OR public.lp_cron_authorized(repeat('0',64)) IS NOT FALSE
   THEN RAISE EXCEPTION 'Cotejo incorrecto de la clave exclusiva'; END IF;
 RESET ROLE;
END $test$;
ROLLBACK;
