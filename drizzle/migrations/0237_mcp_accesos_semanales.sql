-- Accesos nuevos y renovaciones duran 168 horas a partir de su emisión.
-- Las claves existentes, las propuestas y los acuses conservan su vencimiento.
ALTER TABLE public.mcp_accesos
  ADD COLUMN nombre text NOT NULL DEFAULT 'Asistente MCP',
  ADD COLUMN ultimo_uso timestamptz,
  ADD COLUMN renovacion_de uuid REFERENCES public.mcp_accesos(id),
  ADD COLUMN modo text NOT NULL DEFAULT 'clave';
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mcp_servicio(p_huella text, p_accion text, p_datos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE a public.mcp_accesos; s public.mcp_solicitudes; res jsonb; clave_req uuid; cuota jsonb;
BEGIN
 IF p_accion='conectado' THEN
   SELECT * INTO a FROM public.mcp_accesos k
   WHERE k.huella=p_huella AND k.revocado IS NULL AND k.vence>clock_timestamp() FOR NO KEY UPDATE;
   IF NOT FOUND OR a.perfil IS DISTINCT FROM public._mcp_perfil(a.org,a.persona)
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   UPDATE public.mcp_accesos SET ultimo_uso=clock_timestamp()
    WHERE id=a.id AND (ultimo_uso IS NULL OR ultimo_uso<=clock_timestamp()-interval '1 minute');
   RETURN '{"ok":true}';
 END IF;
 SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.revocado IS NULL AND k.vence>clock_timestamp() FOR SHARE;
 IF NOT FOUND OR a.perfil IS DISTINCT FROM public._mcp_perfil(a.org,a.persona)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='contexto' THEN RETURN jsonb_build_object('preparar',a.preparar); END IF;
 IF p_datos IS NULL OR jsonb_typeof(p_datos)<>'object' OR octet_length(p_datos::text)>4096 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN RETURN '{"error":"MCP_LIMITE"}'; END IF;
 IF p_accion='consultar' THEN RETURN public._mcp_consulta(a.org,p_datos); END IF;
 IF p_accion='estado' THEN
   SELECT * INTO s FROM public.mcp_solicitudes WHERE id=(p_datos->>'id')::uuid AND org=a.org AND persona=a.persona AND acceso=a.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 ELSIF p_accion='preparar' AND a.preparar THEN
   clave_req:=(p_datos->>'clave')::uuid;
   IF clave_req IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('mcp:'||a.persona||clave_req,0));
   SELECT * INTO s FROM public.mcp_solicitudes WHERE clave=clave_req AND org=a.org AND persona=a.persona;
   IF FOUND THEN
     IF s.datos IS DISTINCT FROM p_datos OR s.acceso<>a.id THEN RAISE EXCEPTION 'MCP_CLAVE'; END IF;
   ELSE
     res:=public._mcp_resumen(a.org,p_datos);
     IF EXISTS (
       SELECT FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso
       WHERE x.org=a.org AND x.cuenta=(res->>'cuenta')::uuid AND x.acuse IS NULL
         AND x.vence>clock_timestamp() AND k.revocado IS NULL
         AND (p_datos->>'accion'='vinculos' OR x.datos->>'accion'='vinculos')
         AND EXISTS (
           SELECT FROM jsonb_array_elements(coalesce(x.datos->'partidas',jsonb_build_array(x.datos))) previa
           CROSS JOIN jsonb_array_elements(coalesce(p_datos->'partidas',jsonb_build_array(p_datos))) propuesta
           WHERE (previa->>'linea')::uuid=(propuesta->>'linea')::uuid
             OR (coalesce(previa->>'movimiento',previa->>'destino'))::uuid=
                (coalesce(propuesta->>'movimiento',propuesta->>'destino'))::uuid
         )
     ) THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
     INSERT INTO public.mcp_solicitudes(acceso,org,persona,cuenta,clave,datos,resumen,version,vence)
     VALUES(a.id,a.org,a.persona,(res->>'cuenta')::uuid,clave_req,p_datos,res,
       encode(sha256(convert_to(res::text,'UTF8')),'hex'),least(a.vence,clock_timestamp()+interval '30 minutes'))
     RETURNING * INTO s;
   END IF;
 ELSE RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN jsonb_build_object('id',s.id,'cuenta',s.cuenta,'fecha',s.resumen->>'fecha','vence',s.vence,
   'version',s.version,'estado',coalesce(s.acuse->>'estado',CASE WHEN s.vence<=clock_timestamp() THEN 'vencida' ELSE 'pendiente' END),
   'acuse',s.acuse,'resumen',s.resumen);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mcp_erp(p_org uuid, p_accion text, p_datos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
#variable_conflict use_variable
DECLARE actor uuid:=auth.uid(); perfil jsonb; a public.mcp_accesos; s public.mcp_solicitudes;
 secreto text; actual jsonb; id_req uuid:=(p_datos->>'id')::uuid; resultado jsonb; nota text;
 nombre_asistente text; permite_preparar boolean; emitido timestamptz;
 cuenta uuid:=(p_datos->>'cuenta')::uuid; estado text; puente jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR actor IS NULL OR p_org IS DISTINCT FROM public.org_scope()
   OR NOT public.conciliacion_habilitada(p_org)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='revocar' THEN
   UPDATE public.mcp_accesos SET revocado=coalesce(revocado,clock_timestamp())
    WHERE org=p_org AND persona=actor AND id=id_req;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   RETURN '{"ok":true}';
 END IF;
 perfil:=public._mcp_perfil(p_org,actor);
 IF p_accion='conexiones' THEN
   RETURN jsonb_build_object(
     'empresa',(SELECT nombre FROM public.organizations WHERE id=p_org),
     'rfc',perfil->>'rfc',
     'accesos',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (
       SELECT k.id,k.nombre,k.preparar,k.creado,k.vence,k.revocado,k.ultimo_uso,k.renovacion_de,
         CASE WHEN k.modo='oauth' OR EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id)
           THEN 'oauth' ELSE 'clave' END AS modo,
         CASE WHEN k.revocado IS NOT NULL OR k.perfil<>perfil THEN 'revocada'
              WHEN k.vence<=clock_timestamp() THEN 'expirada'
              WHEN k.vence<=clock_timestamp()+interval '24 hours' THEN 'por_vencer'
              WHEN k.ultimo_uso IS NULL THEN 'pendiente'
              ELSE 'conectada' END AS estado,
         (SELECT count(*) FROM public.mcp_solicitudes t WHERE t.org=p_org AND t.persona=actor AND t.acceso=k.id AND t.acuse IS NULL
           AND t.vence>clock_timestamp() AND k.revocado IS NULL AND k.perfil=perfil) AS pendientes
       FROM public.mcp_accesos k WHERE k.org=p_org AND k.persona=actor
       ORDER BY (k.vence>clock_timestamp() AND k.revocado IS NULL AND k.perfil=perfil) DESC,k.creado DESC,k.id
       LIMIT 55
     ) q),'[]'));
 END IF;
 IF p_accion IN ('crear','renovar','completar_renovacion') THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('mcp-acceso:'||actor,0));
   IF p_accion='completar_renovacion' THEN
     SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=id_req AND k.org=p_org AND k.persona=actor
       AND k.renovacion_de IS NOT NULL AND k.revocado IS NULL AND k.vence>clock_timestamp() AND k.perfil=perfil
       FOR NO KEY UPDATE;
     IF NOT FOUND OR a.ultimo_uso IS NULL THEN RAISE EXCEPTION 'MCP_RENOVACION'; END IF;
     UPDATE public.mcp_accesos SET revocado=coalesce(revocado,clock_timestamp())
       WHERE org=p_org AND persona=actor AND id=a.renovacion_de;
     RETURN '{"ok":true}';
   END IF;
   IF (SELECT count(*) FROM public.mcp_accesos WHERE org=p_org AND persona=actor
     AND revocado IS NULL AND vence>clock_timestamp())>=5 THEN RAISE EXCEPTION 'MCP_MAXIMO'; END IF;
   IF p_accion='renovar' THEN
     SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=id_req AND k.org=p_org AND k.persona=actor
       AND k.revocado IS NULL AND k.vence>clock_timestamp() AND k.perfil=perfil
       FOR NO KEY UPDATE;
     IF NOT FOUND OR a.modo='oauth' OR EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=a.id)
       OR EXISTS(SELECT FROM public.mcp_accesos v WHERE v.renovacion_de=a.id
       AND v.revocado IS NULL AND v.vence>clock_timestamp())
       OR EXISTS(SELECT FROM public.mcp_accesos v WHERE v.id=a.renovacion_de
       AND v.revocado IS NULL AND v.vence>clock_timestamp())
     THEN RAISE EXCEPTION 'MCP_RENOVACION'; END IF;
     nombre_asistente:=a.nombre;
     permite_preparar:=a.preparar;
   ELSE
     IF jsonb_typeof(p_datos->'preparar') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     nombre_asistente:=trim(coalesce(p_datos->>'nombre','Asistente MCP'));
     IF length(nombre_asistente) NOT BETWEEN 1 AND 60 OR nombre_asistente ~ '[[:cntrl:]]'
     THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
     permite_preparar:=(p_datos->>'preparar')::boolean;
   END IF;
   secreto:='lc_mcp_'||encode(extensions.gen_random_bytes(32),'hex');
   emitido:=clock_timestamp();
   INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,creado,vence,nombre,renovacion_de)
    VALUES(p_org,actor,perfil,encode(sha256(convert_to(secreto,'UTF8')),'hex'),permite_preparar,
      emitido,emitido+interval '168 hours',nombre_asistente,a.id) RETURNING * INTO a;
   RETURN jsonb_build_object('token',secreto,'id',a.id,'vence',a.vence);
 ELSIF p_accion='bandeja' THEN
   RETURN jsonb_build_object(
    'accesos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',k.id,'preparar',k.preparar,'vence',k.vence) ORDER BY k.vence)
      FROM public.mcp_accesos k WHERE k.org=p_org AND k.persona=actor AND k.revocado IS NULL AND k.vence>clock_timestamp()),'[]'),
    'solicitudes',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (
      SELECT x.id,x.creada,x.cuenta,c.alias,x.resumen->>'accion' AS accion,x.resumen->>'fecha' AS fecha,
        coalesce(x.acuse->>'estado',CASE WHEN x.vence<=clock_timestamp() THEN 'vencida'
        WHEN k.revocado IS NOT NULL OR k.perfil<>perfil THEN 'revocada' ELSE 'pendiente' END) AS estado
      FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso
      JOIN public.cuentas_bancarias c ON c.id=x.cuenta AND c.organization_id=x.org
      WHERE x.org=p_org AND x.persona=actor AND (cuenta IS NULL OR x.cuenta=cuenta)
      ORDER BY (x.acuse IS NULL AND x.vence>clock_timestamp() AND k.revocado IS NULL AND k.perfil=perfil) DESC,x.creada DESC LIMIT 50
    ) q),'[]'));
 END IF;
 SELECT * INTO s FROM public.mcp_solicitudes x WHERE x.id=id_req AND x.org=p_org AND x.persona=actor AND x.cuenta=cuenta FOR UPDATE;
 IF NOT FOUND OR p_accion NOT IN ('detalle','aprobar','rechazar','devolver') OR p_accion IS NULL
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion<>'detalle' AND s.version IS DISTINCT FROM p_datos->>'version' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF s.acuse IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=s.acceso AND k.persona=actor AND k.org=p_org AND k.preparar
      AND k.revocado IS NULL AND k.perfil=perfil FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF s.vence<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_VENCIDA'; END IF;
   IF p_accion IN ('aprobar','rechazar','devolver') THEN
     nota:=trim(coalesce(p_datos->>'motivo',''));
     IF length(nota) NOT BETWEEN 1 AND 400 THEN RAISE EXCEPTION 'MCP_MOTIVO'; END IF;
     IF p_accion='aprobar' THEN
       actual:=public._mcp_resumen(p_org,s.datos);
       IF actual IS DISTINCT FROM s.resumen OR s.vence<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
       resultado:=public._mcp_aplicar(s);
     END IF;
     estado:=CASE p_accion WHEN 'aprobar' THEN 'registrada' WHEN 'devolver' THEN 'devuelta' ELSE 'rechazada' END;
     UPDATE public.mcp_solicitudes SET acuse=coalesce(resultado,'{}')||jsonb_build_object(
       'solicitud',s.id,'autor',s.persona,'responsable',actor,'fecha',clock_timestamp(),'version',s.version,
       'estado',estado,'motivo',nota) WHERE id=s.id AND acuse IS NULL RETURNING * INTO STRICT s;
   END IF;
 END IF;
 SELECT jsonb_build_object('estado',c.state,'pausa',c.state='paused','entrega',q.status,'poliza',q.poliza_id) INTO puente
 FROM public.lp_connections c LEFT JOIN LATERAL (SELECT x.status,x.poliza_id FROM public.lp_outbox x
   WHERE x.org=p_org AND x.source=s.acuse->>'pago' AND x.kind=CASE s.resumen->>'accion'
     WHEN 'pago' THEN 'payment' WHEN 'cobro' THEN 'receipt' END ORDER BY x.seq DESC LIMIT 1) q ON true WHERE c.org=p_org;
 RETURN jsonb_build_object('id',s.id,'version',s.version,'creada',s.creada,'vence',s.vence,'resumen',s.resumen,
   'autor',s.persona,'acuse',s.acuse,'puente',puente);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mcp_oauth_alta(p_org uuid, p_actor uuid, p_issuer text, p_subject text, p_client text, p_prepare boolean, p_vence timestamp with time zone) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE v_perfil jsonb; v_previo public.mcp_accesos; v_id uuid; v_actual uuid; v_emitido timestamptz;
BEGIN
 IF p_prepare IS NULL OR p_vence IS NULL OR p_vence<=clock_timestamp()
 THEN RAISE EXCEPTION 'MCP_OAUTH_INPUT'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('mcp-acceso:'||p_actor,0));
 PERFORM pg_advisory_xact_lock(hashtextextended(jsonb_build_array(p_issuer,p_subject,p_client)::text,0));
 SELECT o.acceso INTO v_actual FROM public.mcp_oauth_accesos o
   WHERE o.issuer=p_issuer AND o.subject=p_subject AND o.client_id=p_client FOR UPDATE;
 SELECT a.* INTO v_previo FROM public.mcp_accesos a WHERE a.id=v_actual FOR UPDATE;
 IF FOUND AND (v_previo.org<>p_org OR v_previo.persona<>p_actor OR
    (v_previo.revocado IS NULL AND v_previo.vence>clock_timestamp()))
 THEN RAISE EXCEPTION 'MCP_OAUTH_VINCULADO'; END IF;
 v_perfil:=public._mcp_perfil(p_org,p_actor);
 IF (SELECT count(*) FROM public.mcp_accesos WHERE org=p_org AND persona=p_actor
     AND revocado IS NULL AND vence>clock_timestamp())>=5 THEN RAISE EXCEPTION 'MCP_MAXIMO'; END IF;
 v_emitido:=clock_timestamp();
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,creado,vence,nombre,modo)
 VALUES(p_org,p_actor,v_perfil,encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex'),
   p_prepare,v_emitido,least(p_vence,v_emitido+interval '168 hours'),'Asistente OAuth','oauth')
 RETURNING id INTO v_id;
 INSERT INTO public.mcp_oauth_accesos(issuer,subject,client_id,acceso)
 VALUES(p_issuer,p_subject,p_client,v_id)
 ON CONFLICT(issuer,subject,client_id) DO UPDATE SET acceso=excluded.acceso;
 RETURN v_id;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mcp_oauth_servicio(p_issuer text, p_subject text, p_client text, p_prepare boolean, p_action text, p_args jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE v_acceso public.mcp_accesos; v_resultado jsonb; v_id uuid;
BEGIN
 SELECT o.acceso INTO v_id FROM public.mcp_oauth_accesos o
   WHERE o.issuer=p_issuer AND o.subject=p_subject AND o.client_id=p_client FOR SHARE;
 IF p_action='conectado' THEN
   SELECT a.* INTO v_acceso FROM public.mcp_accesos a
     WHERE a.id=v_id AND a.revocado IS NULL AND a.vence>clock_timestamp() FOR NO KEY UPDATE;
 ELSE
   SELECT a.* INTO v_acceso FROM public.mcp_accesos a
     WHERE a.id=v_id AND a.revocado IS NULL AND a.vence>clock_timestamp() FOR SHARE;
 END IF;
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
