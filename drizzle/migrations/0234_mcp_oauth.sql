-- El acceso OAuth conserva una sola identidad y empresa durante la renovación del token.
-- Vinculación operativa restringida al servicio. Las credenciales interactivas siguen su flujo.
CREATE TABLE public.mcp_oauth_accesos (
 issuer text NOT NULL CHECK(length(issuer) BETWEEN 9 AND 400 AND issuer LIKE 'https://%'),
 subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 400),
 client_id text NOT NULL CHECK(length(client_id) BETWEEN 1 AND 400),
 acceso uuid NOT NULL UNIQUE REFERENCES public.mcp_accesos,
 PRIMARY KEY(issuer,subject,client_id)
);
ALTER TABLE public.mcp_oauth_accesos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_oauth_accesos FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.mcp_oauth_alta(
 p_org uuid,p_actor uuid,p_issuer text,p_subject text,p_client text,p_prepare boolean,p_vence timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_perfil jsonb; v_previo public.mcp_accesos; v_id uuid; v_actual uuid;
BEGIN
 IF p_prepare IS NULL OR p_vence IS NULL OR p_vence<=clock_timestamp()
   OR p_vence>clock_timestamp()+interval '90 days'
 THEN RAISE EXCEPTION 'MCP_OAUTH_INPUT'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_issuer,p_subject,p_client)::text,0));
 SELECT o.acceso INTO v_actual FROM public.mcp_oauth_accesos o
   WHERE o.issuer=p_issuer AND o.subject=p_subject AND o.client_id=p_client FOR UPDATE;
 SELECT a.* INTO v_previo FROM public.mcp_accesos a WHERE a.id=v_actual FOR UPDATE;
 IF FOUND AND (v_previo.org<>p_org OR v_previo.persona<>p_actor OR
    (v_previo.revocado IS NULL AND v_previo.vence>clock_timestamp()))
 THEN RAISE EXCEPTION 'MCP_OAUTH_VINCULADO'; END IF;
 v_perfil:=public._mcp_perfil(p_org,p_actor);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 VALUES(p_org,p_actor,v_perfil,encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex'),
   p_prepare,p_vence)
 RETURNING id INTO v_id;
 INSERT INTO public.mcp_oauth_accesos(issuer,subject,client_id,acceso)
 VALUES(p_issuer,p_subject,p_client,v_id)
 ON CONFLICT(issuer,subject,client_id) DO UPDATE SET acceso=excluded.acceso;
 RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION public.mcp_oauth_alta(uuid,uuid,text,text,text,boolean,timestamptz) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_alta(uuid,uuid,text,text,text,boolean,timestamptz) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public.mcp_oauth_servicio(
 p_issuer text,p_subject text,p_client text,p_prepare boolean,p_action text,p_args jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE v_acceso public.mcp_accesos; v_resultado jsonb; v_id uuid;
BEGIN
 SELECT o.acceso INTO v_id FROM public.mcp_oauth_accesos o
   WHERE o.issuer=p_issuer AND o.subject=p_subject AND o.client_id=p_client FOR SHARE;
 SELECT a.* INTO v_acceso FROM public.mcp_accesos a
   WHERE a.id=v_id AND a.revocado IS NULL AND a.vence>clock_timestamp() FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_OAUTH_ACCESS' USING ERRCODE='42501'; END IF;
 IF p_action='preparar' AND NOT (p_prepare IS TRUE AND v_acceso.preparar)
   THEN RAISE EXCEPTION 'MCP_OAUTH_ACCESS' USING ERRCODE='42501'; END IF;
 v_resultado:=public.mcp_servicio(v_acceso.huella,p_action,p_args);
 IF p_action='contexto' THEN
   RETURN jsonb_build_object('profileId',v_acceso.id,'scope',
     CASE WHEN v_acceso.preparar AND p_prepare IS TRUE THEN 'prepare' ELSE 'read' END);
 END IF;
 RETURN v_resultado;
EXCEPTION WHEN insufficient_privilege THEN
 RAISE EXCEPTION 'MCP_OAUTH_ACCESS' USING ERRCODE='42501';
END $$;
REVOKE ALL ON FUNCTION public.mcp_oauth_servicio(text,text,text,boolean,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_oauth_servicio(text,text,text,boolean,text,jsonb) TO service_role;
