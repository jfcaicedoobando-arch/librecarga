-- La única vía de decisión es la sesión de Tesorería. El conector ve la
-- coincidencia, nunca la referencia sin enmascarar ni el texto libre del banco.
CREATE FUNCTION public._fx_publicar(p_par jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE STRICT SET search_path='' AS $$
 SELECT (p_par - 'referencia') || jsonb_build_object('referenciaCoincide',
   p_par->>'contraparte' IS NOT NULL AND p_par->>'estado' IN ('disponible','registrado','revertido','existente'))
$$;
REVOKE ALL ON FUNCTION public._fx_publicar(jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public._mcp_consulta(uuid,jsonb) RENAME TO _mcp_consulta_antes_fx;
CREATE FUNCTION public._mcp_consulta(p_org uuid,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 CASE p_datos->>'vista'
 WHEN 'traspasos' THEN
   r:=public._fx_pares(p_org,p_datos);
   RETURN jsonb_set(r,'{pares}',coalesce((SELECT jsonb_agg(public._fx_publicar(p) ORDER BY n)
     FROM jsonb_array_elements(r->'pares') WITH ORDINALITY t(p,n)),'[]'::jsonb));
 WHEN 'vista_traspaso' THEN RETURN public._fx_publicar(public._fx_vista(p_org,p_datos));
 WHEN 'detalle_traspaso' THEN RETURN public._fx_publicar(public._fx_detalle(p_org,(p_datos->>'traspaso')::uuid));
 ELSE RETURN public._mcp_consulta_antes_fx(p_org,p_datos);
 END CASE;
END $$;
REVOKE ALL ON FUNCTION public._mcp_consulta(uuid,jsonb),public._mcp_consulta_antes_fx(uuid,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El intento, la versión y el motivo viajan por separado. No se aceptan importes
-- ni identificadores de movimientos elegidos por el cliente.
ALTER FUNCTION public._mcp_resumen(uuid,jsonb) RENAME TO _mcp_resumen_antes_fx;
CREATE FUNCTION public._mcp_resumen(p_org uuid,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb;
BEGIN
 IF p_datos->>'accion' IS DISTINCT FROM 'traspaso_historico' THEN
   RETURN public._mcp_resumen_antes_fx(p_org,p_datos);
 END IF;
 IF p_datos-ARRAY['accion','cuenta','linea','contraparte','revision','motivo','clave']<>'{}'::jsonb
   OR (p_datos->>'clave')::uuid IS NULL OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
   OR char_length(btrim(p_datos->>'motivo')) NOT BETWEEN 20 AND 400
   OR coalesce(p_datos->>'revision','') !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 r:=public._fx_vista(p_org,p_datos);
 IF r->>'estado' IS DISTINCT FROM 'disponible' OR r->>'version' IS DISTINCT FROM p_datos->>'revision'
 THEN RAISE EXCEPTION 'LC_FX_REVISAR'; END IF;
 RETURN r||jsonb_build_object('accion','traspaso_historico','motivo',btrim(p_datos->>'motivo'));
END $$;
REVOKE ALL ON FUNCTION public._mcp_resumen(uuid,jsonb),public._mcp_resumen_antes_fx(uuid,jsonb)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Un par reserva también la línea de la otra cuenta. El mismo orden de bloqueo
-- se usa al consultar desde cualquiera de sus dos extremos.
CREATE FUNCTION public._fx_reservar(p_org uuid,p_datos jsonb) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE ids uuid[]; i uuid; es_fx boolean:=p_datos->>'accion'='traspaso_historico';
BEGIN
 SELECT array_agg(DISTINCT id ORDER BY id) INTO ids FROM (
   SELECT (partida->>'linea')::uuid AS id
     FROM jsonb_array_elements(coalesce(p_datos->'partidas',jsonb_build_array(p_datos))) partida
   UNION ALL SELECT (p_datos->>'contraparte')::uuid WHERE es_fx
 ) t WHERE id IS NOT NULL;
 IF ids IS NULL THEN RETURN; END IF;
 FOREACH i IN ARRAY ids LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended('fx:'||p_org||':'||i,0));
 END LOOP;
 IF EXISTS (
   SELECT FROM public.mcp_solicitudes s JOIN public.mcp_accesos a ON a.id=s.acceso AND a.org=s.org
    WHERE s.org=p_org AND s.acuse IS NULL AND least(s.vence,a.vence)>clock_timestamp() AND a.revocado IS NULL
      AND (es_fx OR s.datos->>'accion'='traspaso_historico')
      AND ((s.datos->>'accion'='traspaso_historico' AND (s.datos->>'contraparte')::uuid=ANY(ids))
        OR EXISTS (SELECT FROM jsonb_array_elements(coalesce(s.datos->'partidas',jsonb_build_array(s.datos))) prev
                    WHERE (prev->>'linea')::uuid=ANY(ids)))
 ) THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
END $$;
REVOKE ALL ON FUNCTION public._fx_reservar(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Mantener los permisos, la cuota, la idempotencia y la vigencia de las
-- solicitudes vigentes. Si cambia el contrato previo, detener la migración.
DO $fx_mcp$
DECLARE
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 erp text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 resumen text:=$a$res:=public._mcp_resumen(a.org,p_datos);$a$;
 salida text:=$a$'acuse',s.acuse,'resumen',s.resumen);$a$;
 linea text:=$a$x.datos->>'accion'='pago_historico' THEN x.datos->>'linea'$a$;
 guardia text:=$a$s.datos->>'accion' IN ('reasignar','pago_historico','factura_proveedor')$a$;
BEGIN
 IF cardinality(string_to_array(srv,resumen))<>2 OR cardinality(string_to_array(srv,salida))<>2
    OR cardinality(string_to_array(erp,linea))<>2 OR cardinality(string_to_array(erp,guardia))<>2
 THEN RAISE EXCEPTION 'LC_FX_CONTRATO_MCP'; END IF;
 srv:=replace(srv,resumen,$a$PERFORM public._fx_reservar(a.org,p_datos);
     $a$||resumen);
 EXECUTE replace(srv,salida,$a$'acuse',CASE WHEN s.datos->>'accion'='traspaso_historico' AND s.acuse ? 'resultado'
     THEN jsonb_set(s.acuse,'{resultado}',public._fx_publicar(s.acuse->'resultado')) ELSE s.acuse END,
   'resumen',CASE WHEN s.datos->>'accion'='traspaso_historico'
     THEN public._fx_publicar(s.resumen) ELSE s.resumen END);$a$);
 erp:=replace(erp,linea,$a$x.datos->>'accion' IN ('pago_historico','traspaso_historico') THEN x.datos->>'linea'$a$);
 EXECUTE replace(erp,guardia,$a$s.datos->>'accion' IN ('reasignar','pago_historico','factura_proveedor','traspaso_historico')$a$);
END $fx_mcp$;
--> statement-breakpoint
-- La aprobación usa exclusivamente la solicitud de la persona actual y las
-- dos versiones comprobadas por el servidor. Un reintento devuelve el acuse.
CREATE FUNCTION public._fx_decidir(p_org uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.mcp_solicitudes; k public.mcp_accesos; actor uuid:=auth.uid();
 estado text; resultado jsonb; actual jsonb; fin timestamptz;
BEGIN
 SELECT * INTO s FROM public.mcp_solicitudes x WHERE x.id=(p_datos->>'id')::uuid AND x.org=p_org
   AND x.persona=actor AND x.datos->>'accion'='traspaso_historico' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO k FROM public.mcp_accesos a WHERE a.id=s.acceso AND a.org=p_org AND a.persona=actor
   AND a.revocado IS NULL AND a.preparar FOR SHARE;
 IF NOT FOUND OR k.perfil IS DISTINCT FROM public._mcp_perfil(p_org,actor)
 THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 fin:=least(s.vence,k.vence);
 estado:=coalesce(s.acuse->>'estado',CASE WHEN fin<=clock_timestamp() THEN 'vencida' ELSE 'pendiente' END);
 IF p_accion='propuesta' THEN
   IF estado='pendiente' THEN
     BEGIN
       actual:=public._mcp_resumen(p_org,s.datos);
       IF actual IS DISTINCT FROM s.resumen THEN estado:='desactualizada'; END IF;
     EXCEPTION WHEN raise_exception OR invalid_parameter_value THEN estado:='desactualizada'; END;
   END IF;
   RETURN jsonb_build_object('id',s.id,'version',s.version,'accion','traspaso_historico','estado',estado,
     'resumen',s.resumen,'acuse',s.acuse,'vence',fin);
 END IF;
 IF p_datos->>'version' IS DISTINCT FROM s.version THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF s.acuse IS NOT NULL THEN
   IF estado='registrada' AND p_accion='aprobar' THEN RETURN s.acuse->'resultado'; END IF;
   IF estado='rechazada' AND p_accion='rechazar' THEN RETURN '{"estado":"rechazada"}'::jsonb; END IF;
   RAISE EXCEPTION 'MCP_REVISAR';
 END IF;
 IF estado<>'pendiente' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF p_accion='rechazar' THEN
   estado:='rechazada';
 ELSIF p_accion='aprobar' THEN
   actual:=public._mcp_resumen(p_org,s.datos);
   IF actual IS DISTINCT FROM s.resumen OR fin<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   resultado:=public._fx_aplicar(p_org,s.datos,actual->>'version',s.id);
   IF resultado->>'estado' IS DISTINCT FROM 'registrado' OR fin<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   estado:='registrada';
 ELSE RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 UPDATE public.mcp_solicitudes SET acuse=jsonb_build_object('solicitud',s.id,'fecha',clock_timestamp(),
   'autor',s.persona,'responsable',actor,'version',s.version,'estado',estado)
   || CASE WHEN resultado IS NULL THEN '{}'::jsonb ELSE jsonb_build_object(
     'traspaso',resultado->'traspaso','folio',resultado->'folio','resultado',resultado) END
  WHERE id=s.id AND acuse IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 RETURN coalesce(resultado,'{"estado":"rechazada"}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public._fx_decidir(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.fx_traspaso(p_accion text,p_datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); datos jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR actor IS NULL OR empresa IS NULL
   OR public.conciliacion_habilitada(empresa) IS NOT TRUE
   OR public.has_any_role_in_org_exact(actor,ARRAY['contador','tesorero','admin','admin_org']::public.app_role[],empresa) IS NOT TRUE
 THEN RAISE EXCEPTION 'LC_FX_ACCESO' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>4096 THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
 CASE p_accion
 WHEN 'pares' THEN RETURN public._fx_pares(empresa,p_datos);
 WHEN 'vista' THEN RETURN public._fx_vista(empresa,p_datos);
 WHEN 'detalle' THEN RETURN public._fx_detalle(empresa,(p_datos->>'traspaso')::uuid);
 WHEN 'propuesta','aprobar','rechazar' THEN RETURN public._fx_decidir(empresa,p_accion,p_datos);
 WHEN 'registrar' THEN
   datos:=p_datos||jsonb_build_object('accion','traspaso_historico');
   IF p_datos-ARRAY['cuenta','linea','contraparte','revision','motivo','clave']<>'{}'::jsonb
     OR (p_datos->>'clave')::uuid IS NULL OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
     OR char_length(btrim(p_datos->>'motivo')) NOT BETWEEN 20 AND 400
     OR coalesce(p_datos->>'revision','') !~ '^[0-9a-f]{64}$'
   THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
   PERFORM public._fx_reservar(empresa,datos);
   RETURN public._fx_aplicar(empresa,datos,datos->>'revision',(datos->>'clave')::uuid);
 WHEN 'revertir' THEN
   IF jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string' OR char_length(btrim(p_datos->>'motivo')) NOT BETWEEN 20 AND 400
     OR coalesce(p_datos->>'revision','') !~ '^[0-9a-f]{64}$'
   THEN RAISE EXCEPTION 'LC_FX_DATOS'; END IF;
   RETURN public._fx_revertir(empresa,(p_datos->>'traspaso')::uuid,p_datos->>'revision',btrim(p_datos->>'motivo'));
 ELSE RAISE EXCEPTION 'LC_FX_DATOS'; END CASE;
EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format THEN RAISE EXCEPTION 'LC_FX_DATOS';
END $$;
REVOKE ALL ON FUNCTION public.fx_traspaso(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.fx_traspaso(text,jsonb) TO authenticated;
