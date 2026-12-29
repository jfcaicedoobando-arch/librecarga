-- Cada autorización fiscal pertenece a una conexión. Crear o renovar una clave
-- genera otra fila y exige una nueva decisión, incluso si permite preparar.
ALTER TABLE public.mcp_accesos ADD COLUMN rep_fiscal boolean NOT NULL DEFAULT false;
ALTER TABLE public.sustituciones_rep
 ADD COLUMN timbrado_via_mcp boolean NOT NULL DEFAULT false,
 ADD COLUMN cancelacion_via_mcp boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE FUNCTION public.mcp_permiso_rep(p_org uuid, p_acceso uuid DEFAULT NULL, p_habilitado boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE usuario uuid:=auth.uid(); perfil_actual jsonb; acceso public.mcp_accesos;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR usuario IS NULL OR p_org IS DISTINCT FROM public.org_scope()
   OR NOT public.conciliacion_habilitada(p_org) OR num_nonnulls(p_acceso,p_habilitado)=1
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 -- Intersección de la membresía vigente de MCP y la de cobranza fiscal.
 perfil_actual:=public._mcp_perfil(p_org,usuario);
 IF coalesce(perfil_actual->>'rol','') NOT IN ('admin','admin_org','contador')
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_acceso IS NOT NULL THEN
   SELECT * INTO acceso FROM public.mcp_accesos a WHERE a.id=p_acceso AND a.org=p_org AND a.persona=usuario
    AND a.perfil=perfil_actual AND a.preparar AND a.revocado IS NULL AND a.vence>clock_timestamp() FOR NO KEY UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF acceso.rep_fiscal IS DISTINCT FROM p_habilitado THEN
     UPDATE public.mcp_accesos SET rep_fiscal=p_habilitado WHERE id=acceso.id;
     INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
      VALUES(p_org,usuario,'mcp_permiso_rep','configuracion',acceso.id,'Sustitución de REP por MCP',
        jsonb_build_object('habilitado',p_habilitado));
   END IF;
 END IF;
 RETURN jsonb_build_object('accesos',coalesce((SELECT jsonb_agg(a.id ORDER BY a.id)
   FROM public.mcp_accesos a WHERE a.org=p_org AND a.persona=usuario AND a.perfil=perfil_actual
     AND a.preparar AND a.rep_fiscal AND a.revocado IS NULL AND a.vence>clock_timestamp()),'[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION public.mcp_permiso_rep(uuid,uuid,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_permiso_rep(uuid,uuid,boolean) TO authenticated;
--> statement-breakpoint
-- El acceso debe permanecer bloqueado en lectura mientras el servidor reserva
-- cada paso. Una baja previa del permiso o de la membresía invalida el paso.
CREATE FUNCTION public._mcp_rep_habilitado(a public.mcp_accesos)
RETURNS boolean LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 RETURN a.preparar AND a.rep_fiscal AND a.revocado IS NULL AND a.vence>clock_timestamp()
   AND a.perfil->>'rol' IN ('admin','admin_org','contador')
   AND a.perfil=public._mcp_perfil(a.org,a.persona);
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
REVOKE ALL ON FUNCTION public._mcp_rep_habilitado(public.mcp_accesos) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La identidad es la de la conexión comprobada por el servidor. La referencia
-- OAuth nunca sustituye una clave ni se acepta como argumento de una herramienta.
CREATE FUNCTION public.mcp_rep_contexto(p_huella text, p_perfil uuid, p_solicitud uuid DEFAULT NULL,
 p_cuenta uuid DEFAULT NULL, p_original uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.mcp_accesos; salida jsonb; candidatas uuid[]; denegado constant jsonb:='{"habilitado":false}';
BEGIN
 IF num_nonnulls(p_huella,p_perfil)<>1 THEN RETURN denegado; END IF;
 IF p_perfil IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.huella=p_huella AND k.modo='clave'
     AND NOT EXISTS(SELECT FROM public.mcp_oauth_accesos o WHERE o.acceso=k.id) FOR SHARE;
 ELSE
   SELECT k.* INTO a FROM public.mcp_accesos k JOIN public.mcp_oauth_accesos o ON o.acceso=k.id
     WHERE k.id=p_perfil FOR SHARE OF k,o;
 END IF;
 IF NOT FOUND OR public._mcp_rep_habilitado(a) IS NOT TRUE THEN RETURN denegado; END IF;
 IF p_solicitud IS NULL AND p_cuenta IS NULL AND p_original IS NULL THEN RETURN '{"habilitado":true}'; END IF;
 IF p_solicitud IS NOT NULL AND (p_cuenta IS NOT NULL OR p_original IS NOT NULL) THEN RETURN denegado; END IF;
 IF p_solicitud IS NULL THEN
   IF p_cuenta IS NULL OR p_original IS NULL THEN RETURN denegado; END IF;
   -- Recuperar un enlace perdido no inicia ni reintenta el trámite. Un intento
   -- ya usado tiene prioridad, incluso tras el canje y el vencimiento de su
   -- propuesta. Un rechazo sin timbre nunca desplaza a una nueva revisión.
   SELECT coalesce(array_agg(r.id) FILTER (WHERE s.id IS NOT NULL),array_agg(r.id))
    INTO candidatas FROM public.mcp_propuestas_rep r
    JOIN public.pagos_factura p ON p.id=r.pago_id AND p.organization_id=a.org AND p.cuenta_bancaria_id=r.cuenta
    JOIN public.cuentas_bancarias c ON c.id=r.cuenta AND c.organization_id=a.org AND c.activa AND c.deleted_at IS NULL
    LEFT JOIN public.sustituciones_rep s ON s.propuesta_mcp=r.id AND s.organization_id=a.org
      AND s.pago_id=p.id AND s.original=r.original AND s.revision=r.revision
    WHERE r.acceso=a.id AND r.organization_id=a.org AND r.cuenta=p_cuenta AND r.original=p_original
      AND p.deleted_at IS NULL AND (s.fase<>'sin_timbre' OR (s.id IS NULL AND r.vence>clock_timestamp()
        AND upper(p.uuid_rep)=upper(r.original::text) AND p.updated_at=r.version_pago
        AND public._mcp_rep_banco(p)->>'versionBanco'=r.version_banco
        AND NOT EXISTS(SELECT FROM public.sustituciones_rep t WHERE t.pago_id=p.id
          AND t.organization_id=a.org AND t.original=r.original AND t.fase<>'sin_timbre')));
   IF cardinality(candidatas) IS DISTINCT FROM 1 THEN RETURN denegado; END IF;
   RETURN jsonb_build_object('habilitado',true,'solicitud',candidatas[1]);
 END IF;
 SELECT jsonb_build_object('habilitado',true,'actor',a.persona,'org',a.org,'cuenta',r.cuenta,'pago',p.id,
   'original',upper(r.original::text),'revision',r.revision,'versionBanco',r.version_banco,'ambiente',p.ambiente,
   'folioOriginal',coalesce(s.folio_original,CASE WHEN upper(p.uuid_rep)=upper(r.original::text)
      THEN upper(trim(p.serie_rep))||p.folio_rep::text END),
   'folioSustituto',upper(trim(s.serie))||s.folio::text)
 INTO salida FROM public.mcp_propuestas_rep r
 JOIN public.pagos_factura p ON p.id=r.pago_id AND p.organization_id=a.org AND p.cuenta_bancaria_id=r.cuenta
 JOIN public.cuentas_bancarias c ON c.id=r.cuenta AND c.organization_id=a.org AND c.activa AND c.deleted_at IS NULL
 LEFT JOIN public.sustituciones_rep s ON s.propuesta_mcp=r.id AND s.organization_id=a.org
    AND s.pago_id=p.id AND s.original=r.original AND s.revision=r.revision
 WHERE r.id=p_solicitud AND r.acceso=a.id AND r.organization_id=a.org AND p.deleted_at IS NULL
    AND (s.id IS NOT NULL OR (r.vence>clock_timestamp() AND upper(p.uuid_rep)=upper(r.original::text)
      AND p.updated_at=r.version_pago)) FOR SHARE OF r,p,c;
 RETURN coalesce(salida,denegado);
END $$;
REVOKE ALL ON FUNCTION public.mcp_rep_contexto(text,uuid,uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_rep_contexto(text,uuid,uuid,uuid,uuid) TO service_role;
--> statement-breakpoint
-- Los indicadores registran el canal de cada decisión junto al actor, hora y
-- propuesta. Una actualización de seguimiento nunca debe emitir ni cancelar.
CREATE FUNCTION public._mcp_rep_canal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_ uuid; a public.mcp_accesos; r public.mcp_propuestas_rep; banco jsonb;
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.cancelacion_via_mcp THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF NOT NEW.timbrado_via_mcp THEN RETURN NEW; END IF;
   actor_:=NEW.actor;
 ELSE
   IF NEW.timbrado_via_mcp IS DISTINCT FROM OLD.timbrado_via_mcp THEN
     RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
   END IF;
   IF NEW.cancelacion_via_mcp IS NOT DISTINCT FROM OLD.cancelacion_via_mcp THEN RETURN NEW; END IF;
   IF OLD.fase<>'emitido' OR NEW.fase<>'cancelando' OR NEW.cancelacion_via_mcp IS NOT TRUE THEN
     RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
   END IF;
   actor_:=NEW.cancela;
 END IF;
 -- La ventana para iniciar un timbrado no limita la recuperación ni la
 -- cancelación de un intento ya iniciado. Se exige la misma propuesta.
 SELECT * INTO r FROM public.mcp_propuestas_rep x WHERE x.id=NEW.propuesta_mcp
   AND x.organization_id=NEW.organization_id AND x.original=NEW.original AND x.pago_id=NEW.pago_id
   AND x.revision=NEW.revision AND (TG_OP='UPDATE' OR x.vence>clock_timestamp()) FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM public.mcp_accesos k
   WHERE k.id=r.acceso AND k.org=NEW.organization_id AND k.persona=actor_ FOR SHARE;
 IF NOT FOUND OR public._mcp_rep_habilitado(a) IS NOT TRUE THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 SELECT public._mcp_rep_banco(p) INTO banco FROM public.pagos_factura p
   JOIN public.cuentas_bancarias c ON c.id=p.cuenta_bancaria_id AND c.organization_id=p.organization_id
    AND c.id=r.cuenta AND c.activa AND c.deleted_at IS NULL
   WHERE p.id=NEW.pago_id AND p.organization_id=NEW.organization_id AND p.deleted_at IS NULL FOR SHARE OF p,c;
 IF banco->>'conciliado' IS DISTINCT FROM 'true' OR banco->>'versionBanco' IS DISTINCT FROM r.version_banco THEN
   RAISE EXCEPTION 'MCP_REP_BANCO' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._mcp_rep_canal() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER sustitucion_rep_canal BEFORE INSERT OR UPDATE ON public.sustituciones_rep
 FOR EACH ROW EXECUTE FUNCTION public._mcp_rep_canal();
