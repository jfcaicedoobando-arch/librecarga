-- Conexiones de laboratorio. Las autorizaciones no se heredan entre claves
-- ni se administran con una clave del propio conector.
BEGIN;
DO $test$
DECLARE
 org_ uuid:=gen_random_uuid(); otro_org uuid:=gen_random_uuid(); usuario uuid:=gen_random_uuid();
 otro_usuario uuid:=gen_random_uuid(); acceso uuid; lectura uuid; renovado uuid; oauth uuid;
 huella_ text; oauth_hash text; denegado constant jsonb:='{"habilitado":false}';
BEGIN
 IF has_function_privilege('anon','public.mcp_permiso_rep(uuid,uuid,boolean)','EXECUTE')
    OR has_function_privilege('service_role','public.mcp_permiso_rep(uuid,uuid,boolean)','EXECUTE')
    OR has_function_privilege('authenticated','public.mcp_rep_contexto(text,uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.mcp_rep_contexto(text,uuid,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('authenticated','public._mcp_rep_canal()','EXECUTE')
    OR has_function_privilege('service_role','public._mcp_rep_habilitado(public.mcp_accesos)','EXECUTE')
    OR has_column_privilege('authenticated','public.mcp_accesos','rep_fiscal','UPDATE')
 THEN RAISE EXCEPTION 'Privilegios incorrectos para el canal REP'; END IF;

 INSERT INTO public.organizations(id,nombre) VALUES(org_,'Prueba de conexiones'),(otro_org,'Otra empresa');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
   (usuario,usuario||'@example.test','{"skip_auto_org":true}'),
   (otro_usuario,otro_usuario||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role)
 VALUES(org_,usuario,'contador'),(org_,otro_usuario,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(usuario,'contador'),(otro_usuario,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(org_,'AAA010101AAA',current_date-10,'paused',true,'empresa','simulada',false,false);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',usuario,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 acceso:=(public.mcp_erp(org_,'crear','{"preparar":true}')->>'id')::uuid;
 lectura:=(public.mcp_erp(org_,'crear','{"preparar":false}')->>'id')::uuid;
 IF public.mcp_permiso_rep(org_) IS DISTINCT FROM '{"accesos":[]}'::jsonb THEN RAISE EXCEPTION 'Opt-in implícito'; END IF;
 BEGIN
   PERFORM public.mcp_permiso_rep(org_,lectura,true);
   RAISE EXCEPTION 'Activó permisos de lectura';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_permiso_rep(otro_org,acceso,true);
   RAISE EXCEPTION 'Activó permiso fuera de la empresa';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_permiso_rep(org_,acceso);
   RAISE EXCEPTION 'Activó sin valor booleano';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 SELECT huella INTO STRICT huella_ FROM public.mcp_accesos WHERE id=acceso;
 SET LOCAL ROLE service_role;
 IF public.mcp_rep_contexto(huella_,NULL) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Preparar no es emitir'; END IF;
 oauth:=public.mcp_oauth_alta(org_,usuario,'https://qa.example.test',usuario::text,'cliente',true,now()+interval '1 day');
 SET LOCAL ROLE authenticated;
 IF public.mcp_permiso_rep(org_,acceso,true) IS DISTINCT FROM jsonb_build_object('accesos',jsonb_build_array(acceso))
 THEN RAISE EXCEPTION 'No habilitó la clave seleccionada'; END IF;
 PERFORM public.mcp_permiso_rep(org_,acceso,true);
 PERFORM public.mcp_permiso_rep(org_,oauth,true);
 renovado:=(public.mcp_erp(org_,'renovar',jsonb_build_object('id',acceso))->>'id')::uuid;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',otro_usuario,'role','authenticated')::text,true);
 IF public.mcp_permiso_rep(org_) IS DISTINCT FROM '{"accesos":[]}'::jsonb THEN RAISE EXCEPTION 'Listó permisos ajenos'; END IF;
 BEGIN
   PERFORM public.mcp_permiso_rep(org_,acceso,false);
   RAISE EXCEPTION 'Cambió permiso de otra persona';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',usuario,'role','authenticated')::text,true);
 SELECT huella INTO STRICT oauth_hash FROM public.mcp_accesos WHERE id=oauth;
 IF (SELECT rep_fiscal FROM public.mcp_accesos WHERE id=renovado) IS DISTINCT FROM false
   OR (SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=acceso AND accion='mcp_permiso_rep'
     AND usuario_id=usuario AND organization_id=org_ AND detalles='{"habilitado":true}'::jsonb)<>1
 THEN RAISE EXCEPTION 'Renovación o bitácora no idempotente'; END IF;
 SET LOCAL ROLE service_role;
 IF public.mcp_rep_contexto(huella_,NULL) IS DISTINCT FROM '{"habilitado":true}'::jsonb
   OR public.mcp_rep_contexto(NULL,oauth) IS DISTINCT FROM '{"habilitado":true}'::jsonb
   OR public.mcp_rep_contexto(huella_,oauth) IS DISTINCT FROM denegado
   OR public.mcp_rep_contexto(NULL,NULL) IS DISTINCT FROM denegado
   OR public.mcp_rep_contexto(NULL,acceso) IS DISTINCT FROM denegado
   OR public.mcp_rep_contexto(oauth_hash,NULL) IS DISTINCT FROM denegado
   OR public.mcp_rep_contexto(huella_,NULL,gen_random_uuid()) IS DISTINCT FROM denegado
 THEN RAISE EXCEPTION 'Identidad fiscal ambigua o propuesta ajena'; END IF;
 RESET ROLE;
 BEGIN
   UPDATE public.organization_members SET role='tesorero' WHERE organization_id=org_ AND user_id=usuario;
   IF public.mcp_rep_contexto(huella_,NULL) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Rol no fiscal'; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM public.mcp_permiso_rep(org_);
   RAISE EXCEPTION 'El rol de tesorero administró permisos fiscales';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 UPDATE public.mcp_accesos SET vence=clock_timestamp()-interval '1 second' WHERE id=oauth;
 IF public.mcp_rep_contexto(NULL,oauth) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Aceptó OAuth vencido'; END IF;
 SET LOCAL ROLE authenticated;
 IF public.mcp_permiso_rep(org_,acceso,false) IS DISTINCT FROM '{"accesos":[]}'::jsonb THEN RAISE EXCEPTION 'Baja fallida'; END IF;
 RESET ROLE;
 IF public.mcp_rep_contexto(huella_,NULL) IS DISTINCT FROM denegado
   OR NOT EXISTS(SELECT FROM public.bitacora_actividad WHERE entidad_id=acceso AND accion='mcp_permiso_rep'
     AND detalles='{"habilitado":false}'::jsonb AND usuario_id=usuario)
 THEN RAISE EXCEPTION 'Baja sin efecto o sin registro'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM public.mcp_permiso_rep(org_,acceso,true);
 PERFORM public.mcp_erp(org_,'revocar',jsonb_build_object('id',acceso));
 RESET ROLE;
 IF public.mcp_rep_contexto(huella_,NULL) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Aceptó conexión revocada'; END IF;
END $test$;
ROLLBACK;
