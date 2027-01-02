-- Publicar los segundos calculados por el limitador general del MCP.
-- La cuota conserva la ventana y la clave por organización y persona.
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
   IF NOT FOUND OR a.perfil IS DISTINCT FROM mcp_privado.actual(a)
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   UPDATE public.mcp_accesos SET ultimo_uso=clock_timestamp()
    WHERE id=a.id AND (ultimo_uso IS NULL OR ultimo_uso<=clock_timestamp()-interval '1 minute');
   RETURN '{"ok":true}';
 END IF;
 SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.revocado IS NULL AND k.vence>clock_timestamp() FOR SHARE;
 IF NOT FOUND OR a.perfil IS DISTINCT FROM mcp_privado.actual(a)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='contexto' THEN
   res:=mcp_privado.contexto(a);
   -- Un perfil financiero sin lecturas extra conserva el contrato histórico, también en OAuth.
   IF res->'modular'='false' AND res->'lecturas'='[]' THEN res:='{}'; END IF;
   RETURN jsonb_build_object('preparar',a.preparar)||res;
 END IF;
 IF a.perfil->'modular'='true' AND p_accion IS DISTINCT FROM 'lectura' THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p_accion IN ('ag19_archivo_contexto','ag19_fuentes','ag19_preparar','ag19_expediente','ag19_estado') THEN
   IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>
      (CASE WHEN p_accion='ag19_preparar' THEN 11542528 ELSE 8192 END) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
   IF cuota->>'ok' IS DISTINCT FROM 'true' THEN
     RETURN jsonb_build_object('error','MCP_LIMITE','retry_after',cuota->'retry_after');
   END IF;
   RETURN public._ag19_mcp(a,p_accion,p_datos);
 END IF;
 IF p_datos IS NULL OR jsonb_typeof(p_datos)<>'object' OR octet_length(p_datos::text)>
  (CASE WHEN p_accion='preparar' AND a.preparar AND p_datos->>'accion'='proponer_rep'
          AND p_datos#>'{fiscal,version}'='2'::jsonb THEN 32768 ELSE 4096 END) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN
   RETURN jsonb_build_object('error','MCP_LIMITE','retry_after',cuota->'retry_after');
 END IF;
 IF p_accion='lectura' THEN
   RETURN mcp_privado.leer(a,p_datos);
 END IF;
 IF p_accion='consultar' AND p_datos->>'vista'='rep_fuente' THEN
   IF p_datos->'v2'='true'::jsonb THEN
     RETURN public._mcp_rep_fuente_v2(a.org,(p_datos->>'cuenta')::uuid,(p_datos->>'original')::uuid);
   END IF;
   RETURN public._mcp_rep_fuente(a.org,(p_datos->>'cuenta')::uuid,(p_datos->>'original')::uuid);
 ELSIF p_accion='consultar' AND p_datos->>'vista'='rep_estado' THEN
   RETURN public._mcp_rep_estado(a,p_datos);
 ELSIF p_accion='preparar' AND a.preparar AND p_datos->>'accion'='proponer_rep' THEN
   RETURN public._mcp_rep_preparar(a,p_datos);
 END IF;
 IF p_accion IN ('previsualizar_consolidacion','preparar_correccion_pago_proveedor',
    'preparar_consolidacion_compra','preparar_consolidacion_documentos') THEN
   RETURN public._ag18_revisar(a.org,p_accion,p_datos);
 END IF;
 IF p_accion='preparar' AND p_datos->>'accion'='consolidacion_embarques'
   AND coalesce(a.perfil->>'rol','') NOT IN ('admin_org','admin')
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='consultar' THEN RETURN public._mcp_consulta(a.org,p_datos); END IF;
 IF p_accion='estado' THEN
   SELECT * INTO s FROM public.mcp_solicitudes WHERE id=(p_datos->>'id')::uuid AND org=a.org AND persona=a.persona AND acceso=a.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 ELSIF p_accion='preparar' AND a.preparar THEN
   IF p_datos->>'accion' IN ('reasignar','factura_proveedor') AND
      coalesce(a.perfil->>'rol','') NOT IN ('contador','admin','admin_org')
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   clave_req:=(p_datos->>'clave')::uuid;
   IF clave_req IS NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('mcp:'||a.persona||clave_req,0));
   SELECT * INTO s FROM public.mcp_solicitudes WHERE clave=clave_req AND org=a.org AND persona=a.persona;
   IF FOUND THEN
     IF s.datos IS DISTINCT FROM p_datos OR s.acceso<>a.id THEN RAISE EXCEPTION 'MCP_CLAVE'; END IF;
   ELSE
     IF p_datos->>'accion'='anticipo_proveedor' AND mcp_privado.activa(a) IS NOT TRUE THEN
       RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
     END IF;
     PERFORM public._fx_reservar(a.org,p_datos);
     res:=public._mcp_resumen(a.org,p_datos);
     -- Reservar y dar de alta en orden por empresa, incluso con claves y conexiones distintas.
     -- La consolidación deriva la línea y los dos movimientos en el servidor, nunca del cliente.
     PERFORM pg_advisory_xact_lock(hashtextextended('mcp:reserva:'||a.org,0));
     IF EXISTS (
       SELECT FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso AND k.org=x.org
       CROSS JOIN LATERAL (VALUES
         (p_datos->>'accion',res,x.datos,x.resumen),
         (x.datos->>'accion',x.resumen,p_datos,res)
       ) par(accion,consolidacion,datos,vista)
       WHERE x.org=a.org AND x.acuse IS NULL AND least(x.vence,k.vence)>clock_timestamp() AND k.revocado IS NULL
         AND par.accion='consolidacion_embarques'
         AND ((par.datos->>'accion'='consolidacion_embarques' AND
             ARRAY[par.vista->>'origen',par.vista->>'destino'] && ARRAY[par.consolidacion->>'origen',par.consolidacion->>'destino'])
           OR EXISTS (
             SELECT FROM (VALUES (par.datos),(par.vista)) fuentes(fuente)
             CROSS JOIN LATERAL jsonb_array_elements(jsonb_build_array(fuente) ||
               CASE WHEN jsonb_typeof(fuente->'partidas')='array' THEN fuente->'partidas' ELSE '[]'::jsonb END) y
             WHERE par.consolidacion->>'linea' IN (lower(y->>'linea'),lower(y->>'contraparte'))
               OR ARRAY[par.consolidacion->>'movimiento',par.consolidacion->>'movimientoDuplicado'] &&
                  ARRAY[lower(y->>'movimiento'),lower(y->>'destino'),lower(y->>'movimientoDuplicado')]
           )))
     THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
     IF EXISTS (
       SELECT FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso
       WHERE x.org=a.org AND x.cuenta=(res->>'cuenta')::uuid AND x.acuse IS NULL
         AND x.vence>clock_timestamp() AND k.revocado IS NULL
         AND (p_datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales','apuntes_extracto')
           OR x.datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales','apuntes_extracto'))
         AND EXISTS (
           SELECT FROM jsonb_array_elements(CASE WHEN x.datos->>'accion'='apuntes_extracto' THEN x.resumen->'partidas'
       ELSE coalesce(x.datos->'partidas',jsonb_build_array(x.datos)) END) previa
           CROSS JOIN jsonb_array_elements(CASE WHEN p_datos->>'accion'='apuntes_extracto' THEN res->'partidas'
       ELSE coalesce(p_datos->'partidas',jsonb_build_array(p_datos)) END) propuesta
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
   'acuse',CASE WHEN s.datos->>'accion'='anticipo_proveedor'
     THEN s.acuse-ARRAY['autor','responsable'] WHEN s.datos->>'accion'='consolidacion_embarques' THEN s.acuse-ARRAY['motivo','autor','responsable']
     WHEN s.datos->>'accion'='apuntes_extracto' THEN s.acuse-ARRAY['motivo','autor','responsable']
     WHEN s.datos->>'accion' IN ('clasificar','vinculos_individuales')
     THEN s.acuse-'motivo' WHEN s.datos->>'accion'='traspaso_historico' AND s.acuse ? 'resultado'
     THEN jsonb_set(s.acuse,'{resultado}',public._fx_publicar(s.acuse->'resultado')) ELSE s.acuse END,
   'resumen',CASE WHEN s.datos->>'accion'='anticipo_proveedor'
     THEN (SELECT jsonb_object_agg(key,value) FROM jsonb_each(s.resumen)
       WHERE key IN ('accion','linea','embarque','proveedor','anticipo','importe','moneda','fecha','numeroPartidas','version'))
     WHEN s.datos->>'accion'='consolidacion_embarques' THEN s.resumen-ARRAY['motivo','soporte','tercero']
     WHEN s.datos->>'accion'='traspaso_historico'
     THEN public._fx_publicar(s.resumen)
     WHEN s.datos->>'accion'='apuntes_extracto' THEN jsonb_set(s.resumen-'motivo','{partidas}',
       (SELECT jsonb_agg(p-ARRAY['referencia','concepto','versionLinea','versionSaldo'] ORDER BY n)
        FROM jsonb_array_elements(s.resumen->'partidas') WITH ORDINALITY t(p,n)))
     WHEN s.datos->>'accion'='clasificar' THEN s.resumen-ARRAY['motivo','referencia']
     WHEN s.datos->>'accion'='vinculos_individuales' THEN jsonb_set(s.resumen-ARRAY['motivo','referencia'],'{partidas}',
       (SELECT jsonb_agg(p-ARRAY['motivo','referenciaBanco','referenciaMovimiento','conceptoMovimiento'] ORDER BY n)
        FROM jsonb_array_elements(s.resumen->'partidas') WITH ORDINALITY t(p,n)))
     ELSE s.resumen END);
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.mcp_servicio(text,text,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.mcp_servicio(text,text,jsonb) TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.mcp_operacion_embarque(p_huella text, p_perfil uuid, p_accion text, p_datos jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
DECLARE a public.mcp_accesos; f mcp_privado.facultades_embarque; s mcp_privado.operaciones_embarque;
 habilitadas text[]; disponibles text[]; estado text; cuota jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'service_role' OR num_nonnulls(p_huella,p_perfil)<>1 THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 IF p_perfil IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.modo='clave'
     AND NOT EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id) FOR SHARE;
 ELSE
   SELECT k.* INTO a FROM public.mcp_accesos k JOIN public.mcp_oauth_accesos o ON o.acceso=k.id
     WHERE k.id=p_perfil FOR SHARE OF k,o;
 END IF;
 disponibles:=mcp_privado.disponibles_embarque(a);
 SELECT * INTO f FROM mcp_privado.facultades_embarque WHERE acceso=a.id FOR SHARE;
 habilitadas:=ARRAY(SELECT unnest(f.permisos) INTERSECT SELECT unnest(disponibles) ORDER BY 1);
 IF p_accion='contexto' THEN RETURN jsonb_build_object('permisos',habilitadas); END IF;
 IF cardinality(disponibles)=0 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>4096
    OR jsonb_strip_nulls(p_datos) IS DISTINCT FROM p_datos
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN
   RETURN jsonb_build_object('error','MCP_LIMITE','retry_after',cuota->'retry_after');
 END IF;
 IF p_accion='insumos_compra' AND 'capturar_nacional'=ANY(habilitadas) THEN
   RETURN mcp_privado.insumos_compra(a,p_datos);
 END IF;
 IF p_accion='remanentes' AND 'aplicar_remanente'=ANY(habilitadas) THEN
   RETURN mcp_privado.consultar_remanentes(a,p_datos);
 END IF;
 IF p_accion='listado' THEN RETURN mcp_privado.listar_operaciones(a,p_datos,f.revision); END IF;
 IF p_accion IN ('revisar_nc','atribuir_nc') THEN
   IF NOT ('atribuir_nc'=ANY(habilitadas)) THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF NOT (p_datos ?& ARRAY['factura','nota']) OR (p_accion='revisar_nc' AND p_datos-ARRAY['factura','nota']<>'{}')
      OR NOT pg_input_is_valid(p_datos->>'factura','uuid') OR NOT pg_input_is_valid(p_datos->>'nota','uuid')
      OR (p_accion='atribuir_nc' AND (
        p_datos->>'autorizacion' IS DISTINCT FROM 'VINCULAR NOTA DE CREDITO'
        OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
        OR p_datos-ARRAY['factura','nota','revision','motivo','autorizacion']<>'{}'))
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   RETURN mcp_privado.vinculos_nc(a.org,a.persona,a.id,f.revision,(p_datos->>'factura')::uuid,
     (p_datos->>'nota')::uuid,p_accion='atribuir_nc',p_datos->>'revision',p_datos->>'motivo');
 END IF;
 IF p_accion='preparar' AND p_datos->>'accion'<>'atribuir_nc' AND p_datos->>'accion'=ANY(habilitadas) THEN
   s:=mcp_privado.preparar_operacion(a,p_datos,f.revision);
 ELSIF p_accion='estado' OR p_accion=ANY(habilitadas) THEN
   SELECT * INTO s FROM mcp_privado.operaciones_embarque x WHERE x.id=(p_datos->>'id')::uuid
      AND x.acceso=a.id AND x.org=a.org AND x.persona=a.persona FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF p_accion<>'estado' THEN
     s:=mcp_privado.decidir_operacion(a,s,p_accion,p_datos,f.revision);
   ELSIF p_datos-ARRAY['id','familia']<>'{}' OR coalesce(p_datos->>'familia','operativa')<>'operativa' THEN
     RAISE EXCEPTION 'MCP_DATOS';
   END IF;
 ELSE RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 estado:=mcp_privado.estado_operacion(s,f.revision);
 RETURN (s.vista-'sello')||jsonb_strip_nulls(jsonb_build_object('id',s.id,'familia','operativa','estado',estado,
    'elegible',estado='pendiente','creada',s.creada,'vence',s.vence,'revision',s.revision,'acuse',s.acuse));
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.mcp_operacion_embarque(text,uuid,text,jsonb) FROM PUBLIC,anon,authenticated;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.mcp_operacion_embarque(text,uuid,text,jsonb) TO service_role;
