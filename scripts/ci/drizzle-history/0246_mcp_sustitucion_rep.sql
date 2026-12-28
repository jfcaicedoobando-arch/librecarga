-- Las solicitudes MCP no reservan ni sustituyen el cobro. Sólo el flujo fiscal
-- autenticado puede iniciar el intento asociado a una revisión vigente.
CREATE TABLE public.mcp_propuestas_rep (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 acceso uuid NOT NULL REFERENCES public.mcp_accesos(id),
 organization_id uuid NOT NULL,
 pago_id uuid NOT NULL REFERENCES public.pagos_factura(id),
 cuenta uuid NOT NULL,
 original uuid NOT NULL,
 clave uuid NOT NULL,
 revision text NOT NULL CHECK (revision ~ '^[a-f0-9]{64}$'),
 version_pago timestamptz NOT NULL,
 version_banco text NOT NULL CHECK (version_banco ~ '^[a-f0-9]{64}$'),
 creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 vence timestamptz NOT NULL,
 UNIQUE(acceso,clave)
);
CREATE INDEX mcp_propuestas_rep_pago ON public.mcp_propuestas_rep(pago_id,original,vence);
ALTER TABLE public.mcp_propuestas_rep ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_propuestas_rep FORCE ROW LEVEL SECURITY;
CREATE POLICY mcp_propuestas_rep_scope ON public.mcp_propuestas_rep AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (public.rls_tenant_scope_ok(organization_id));
REVOKE ALL ON public.mcp_propuestas_rep FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.sustituciones_rep ADD COLUMN propuesta_mcp uuid UNIQUE REFERENCES public.mcp_propuestas_rep(id);
--> statement-breakpoint
-- Exige un único abono por el cobro y aplicaciones vigentes por el total.
-- Sólo se expone la huella de las aplicaciones, sin referencias ni notas.
CREATE FUNCTION public._mcp_rep_banco(p public.pagos_factura) RETURNS jsonb
LANGUAGE sql STABLE SET search_path='' AS $$
 WITH movimientos AS (
   SELECT b.id,b.estado_conciliacion,b.abono,b.cuenta_bancaria_id,b.fecha,
    (SELECT jsonb_agg(jsonb_build_array(a.id,e.id,a.importe,e.importe) ORDER BY a.id)
      FROM public.banco_aplicaciones a JOIN public.banco_evidencias e ON e.id=a.evidencia_id
      WHERE a.movimiento_id=b.id AND a.reverso IS NULL AND e.organization_id=p.organization_id
        AND e.cuenta_id=p.cuenta_bancaria_id AND e.moneda=p.moneda::text AND e.importe>0
        AND NOT EXISTS(SELECT FROM public.banco_aplicaciones x WHERE x.reverso=a.id)) AS aplicaciones
    FROM public.bbva_movimientos b WHERE b.organization_id=p.organization_id
     AND b.pago_factura_id=p.id AND b.deleted_at IS NULL
 )
 SELECT jsonb_build_object('movimiento',m.id,'abono',m.abono,'conciliado',
    coalesce(m.estado_conciliacion='Conciliado' AND m.abono=p.monto
      AND m.cuenta_bancaria_id=p.cuenta_bancaria_id AND
      (SELECT sum((v->>2)::numeric) FROM jsonb_array_elements(m.aplicaciones) v)=p.monto,false),
    'versionBanco',encode(sha256(convert_to(to_jsonb(m)::text,'UTF8')),'hex'))
 FROM movimientos m WHERE (SELECT count(*) FROM movimientos)=1 AND m.cuenta_bancaria_id=p.cuenta_bancaria_id
$$;
--> statement-breakpoint
-- Fuente privada para cotejar el XML en Edge. Jamás se presenta directamente al cliente MCP.
CREATE FUNCTION public._mcp_rep_fuente(org_ uuid, cuenta_ uuid, original_ uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.pagos_factura; factura jsonb; banco jsonb; emisor text;
BEGIN
 SELECT q.* INTO STRICT p FROM public.pagos_factura q JOIN public.cuentas_bancarias c
  ON c.id=q.cuenta_bancaria_id AND c.organization_id=q.organization_id
  WHERE q.organization_id=org_ AND c.id=cuenta_ AND c.activa AND c.deleted_at IS NULL AND q.deleted_at IS NULL
    AND upper(q.uuid_rep::text)=upper(original_::text) AND q.estado_rep='Timbrado'
    AND q.rep_cancellation_status='none' AND q.rep_cancelado_en IS NULL AND q.lote_id IS NULL
    AND q.moneda=c.moneda AND q.facturapi_rep_id ~ '^[a-zA-Z0-9_-]+$'
    AND lower(q.rep_xml_backup_path)=org_::text||'/rep/'||original_::text||'.xml' FOR SHARE OF q,c;
 IF p.fecha_pago<=public.cierre_periodo_fecha(org_) OR p.fecha_pago>public.fecha_negocio_mx()
    THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
 IF EXISTS(SELECT FROM public.sustituciones_rep s WHERE s.pago_id=p.id AND s.fase NOT IN ('finalizada','sin_timbre'))
    THEN RAISE EXCEPTION 'MCP_REP_ACTIVO'; END IF;
 SELECT jsonb_build_object('uuid_fiscal',f.uuid_fiscal,'moneda',f.moneda,'rfc_cliente',f.rfc_cliente,'cliente_id',f.cliente_id),
    c.facturapi_org_id INTO STRICT factura,emisor
 FROM public.facturas f JOIN public.facturapi_credenciales c ON c.organization_id=f.organization_id
 WHERE f.id=p.factura_id AND f.organization_id=org_ AND f.metodo_pago='PPD' AND f.ambiente=p.ambiente
    AND f.evaluacion_fiscal IS NULL AND f.deleted_at IS NULL AND f.uuid_fiscal IS NOT NULL
    AND f.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada') AND nullif(c.facturapi_org_id,'') IS NOT NULL
 FOR SHARE OF f,c;
 banco:=public._mcp_rep_banco(p);
 IF banco->>'conciliado' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'MCP_REP_BANCO'; END IF;
 RETURN banco||jsonb_build_object('emisor',emisor,'factura',factura,'pago',jsonb_build_object(
    'id',p.id,'organization_id',p.organization_id,'factura_id',p.factura_id,'updated_at',p.updated_at,
    'uuid_rep',p.uuid_rep,'facturapi_rep_id',p.facturapi_rep_id,'rep_xml_backup_path',p.rep_xml_backup_path,
    'fecha_pago',p.fecha_pago,'forma_pago',p.forma_pago,'moneda',p.moneda,'monto',p.monto,
    'monto_aplicado_factura',p.monto_aplicado_factura,'tipo_cambio',p.tipo_cambio,'ambiente',p.ambiente));
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_REP_ORIGEN';
END $$;
--> statement-breakpoint
CREATE FUNCTION public._mcp_rep_estado(a public.mcp_accesos, datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.pagos_factura; s public.sustituciones_rep; r public.mcp_propuestas_rep;
 orig uuid:=(datos->>'original')::uuid; ct uuid:=(datos->>'cuenta')::uuid; banco jsonb;
BEGIN
 IF datos ? 'solicitud' THEN
  SELECT * INTO STRICT r FROM public.mcp_propuestas_rep x WHERE x.acceso=a.id AND x.organization_id=a.org
    AND x.id=(datos->>'solicitud')::uuid AND x.original=orig AND x.cuenta=ct;
 END IF;
 SELECT q.* INTO STRICT p FROM public.pagos_factura q JOIN public.cuentas_bancarias c
   ON c.id=q.cuenta_bancaria_id AND c.organization_id=a.org AND c.activa AND c.deleted_at IS NULL
   WHERE q.organization_id=a.org AND c.id=ct AND q.deleted_at IS NULL
     AND (r.id IS NULL OR q.id=r.pago_id) AND (upper(q.uuid_rep)=upper(orig::text)
       OR EXISTS(SELECT FROM public.sustituciones_rep h WHERE h.original=orig AND h.organization_id=a.org AND h.pago_id=q.id));
 SELECT * INTO s FROM public.sustituciones_rep h WHERE h.organization_id=a.org AND h.pago_id=p.id AND h.original=orig
   ORDER BY h.creado DESC,h.id DESC LIMIT 1;
 banco:=public._mcp_rep_banco(p);
 RETURN jsonb_build_object('pago',p.id,'documento',p.factura_id,'original',upper(orig::text),
   'sustituto',upper(s.sustituto::text),'repActual',upper(p.uuid_rep),'estadoRep',p.estado_rep,
   'fase',coalesce(s.fase,'sin_intento'),'timbrado',s.timbrado,'solicitado',s.solicitado,'cerrado',s.cerrado,
   'acuseArchivado',s.fase IS NOT DISTINCT FROM 'finalizada' AND nullif(s.acuse,'') IS NOT NULL,
   'orgAcuse',CASE WHEN s.fase='finalizada' AND s.acuse=a.org||'/rep/'||upper(orig::text)||'-acuse.xml' THEN a.org END,
   'xmlArchivado',nullif(s.respaldo_nuevo,'') IS NOT NULL,'recibido',p.monto,'moneda',p.moneda,
   'conciliado',coalesce((banco->>'conciliado')::boolean,false),'movimiento',banco->'movimiento','abono',banco->'abono',
   'solicitud',r.id,'vence',r.vence,'estadoPropuesta',CASE WHEN r.id IS NULL THEN NULL
    WHEN s.propuesta_mcp=r.id THEN 'utilizada'
    WHEN r.vence<=clock_timestamp() THEN 'vencida'
    WHEN upper(p.uuid_rep) IS DISTINCT FROM upper(orig::text) OR p.updated_at<>r.version_pago OR
      r.version_banco IS DISTINCT FROM banco->>'versionBanco' OR (s.fase IS NOT NULL AND s.fase<>'sin_timbre')
    THEN 'desactualizada' ELSE 'pendiente' END);
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_REP_ORIGEN';
END $$;
--> statement-breakpoint
CREATE FUNCTION public._mcp_rep_preparar(a public.mcp_accesos, d jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r public.mcp_propuestas_rep; fuente jsonb; req uuid:=(d->>'clave')::uuid;
 orig uuid:=(d->>'original')::uuid; ct uuid:=(d->>'cuenta')::uuid;
BEGIN
 IF NOT a.preparar OR num_nonnulls(req,orig,ct,d->>'revision',d->>'versionBanco')<>5 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rep:'||a.org||orig,0));
 SELECT * INTO r FROM public.mcp_propuestas_rep x WHERE x.acceso=a.id AND x.clave=req;
 IF FOUND THEN
   IF (r.original,r.cuenta,r.revision,r.version_banco) IS DISTINCT FROM (orig,ct,d->>'revision',d->>'versionBanco')
    THEN RAISE EXCEPTION 'MCP_CLAVE'; END IF;
 ELSE
   fuente:=public._mcp_rep_fuente(a.org,ct,orig);
   IF fuente->>'versionBanco' IS DISTINCT FROM d->>'versionBanco'
     OR fuente#>>'{pago,id}' IS DISTINCT FROM d->>'pago'
     OR (fuente#>>'{pago,updated_at}')::timestamptz IS DISTINCT FROM (d->>'actualizado')::timestamptz
     THEN RAISE EXCEPTION 'MCP_REP_VERSION'; END IF;
   IF EXISTS(SELECT FROM public.mcp_propuestas_rep x JOIN public.mcp_accesos k ON k.id=x.acceso
     WHERE x.organization_id=a.org AND x.pago_id=(d->>'pago')::uuid AND x.original=orig
       AND x.vence>clock_timestamp() AND k.revocado IS NULL AND k.vence>clock_timestamp()
       AND x.version_banco=d->>'versionBanco' AND x.revision=d->>'revision'
       AND NOT EXISTS(SELECT FROM public.sustituciones_rep h WHERE h.propuesta_mcp=x.id AND h.fase='sin_timbre'))
     THEN RAISE EXCEPTION 'MCP_REP_ACTIVO'; END IF;
   INSERT INTO public.mcp_propuestas_rep(acceso,organization_id,pago_id,cuenta,original,clave,revision,version_banco,version_pago,vence)
   VALUES(a.id,a.org,(d->>'pago')::uuid,ct,orig,req,d->>'revision',d->>'versionBanco',(d->>'actualizado')::timestamptz,
     least(a.vence,clock_timestamp()+interval '30 minutes')) RETURNING * INTO r;
 END IF;
 RETURN public._mcp_rep_estado(a,d||jsonb_build_object('solicitud',r.id));
END $$;
--> statement-breakpoint
-- El enlace no autentica. El servicio JWT comprueba además la organización, el rol fiscal
-- del revisor y la revisión del XML. Se repite esta validación dentro de la reserva.
CREATE FUNCTION public.mcp_validar_propuesta_rep(p_solicitud uuid,p_org uuid,p_pago uuid,p_original uuid,p_revision text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.mcp_propuestas_rep; k public.mcp_accesos; fuente jsonb;
BEGIN
 SELECT * INTO STRICT r FROM public.mcp_propuestas_rep x WHERE x.id=p_solicitud AND x.organization_id=p_org
   AND x.pago_id=p_pago AND x.original=p_original AND x.revision=p_revision AND x.vence>clock_timestamp();
 SELECT * INTO STRICT k FROM public.mcp_accesos z WHERE z.id=r.acceso AND z.org=p_org AND z.preparar
   AND z.revocado IS NULL AND z.vence>clock_timestamp() FOR SHARE;
 IF k.perfil IS DISTINCT FROM public._mcp_perfil(p_org,k.persona)
    OR EXISTS(SELECT FROM public.sustituciones_rep s WHERE s.propuesta_mcp=r.id) THEN RETURN false; END IF;
 fuente:=public._mcp_rep_fuente(p_org,r.cuenta,p_original);
 RETURN fuente->>'versionBanco'=r.version_banco AND fuente#>>'{pago,id}'=p_pago::text
   AND (fuente#>>'{pago,updated_at}')::timestamptz=r.version_pago AND clock_timestamp()<r.vence;
EXCEPTION WHEN no_data_found OR insufficient_privilege THEN RETURN false;
END $$;
--> statement-breakpoint
CREATE FUNCTION public._mcp_rep_guard() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
   IF NEW.propuesta_mcp IS NOT DISTINCT FROM OLD.propuesta_mcp THEN RETURN NEW; END IF;
 ELSIF NEW.propuesta_mcp IS NULL OR public.mcp_validar_propuesta_rep(NEW.propuesta_mcp,NEW.organization_id,
   NEW.pago_id,NEW.original,NEW.revision) IS TRUE THEN RETURN NEW;
 END IF;
 RAISE EXCEPTION 'MCP_REP_VERSION' USING ERRCODE='23514';
END $$;
CREATE TRIGGER sustitucion_rep_mcp BEFORE INSERT OR UPDATE OF propuesta_mcp ON public.sustituciones_rep
 FOR EACH ROW EXECUTE FUNCTION public._mcp_rep_guard();
--> statement-breakpoint
REVOKE ALL ON FUNCTION public._mcp_rep_banco(public.pagos_factura),public._mcp_rep_fuente(uuid,uuid,uuid),
 public._mcp_rep_estado(public.mcp_accesos,jsonb),public._mcp_rep_preparar(public.mcp_accesos,jsonb),
 public._mcp_rep_guard(),public.mcp_validar_propuesta_rep(uuid,uuid,uuid,uuid,text)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_validar_propuesta_rep(uuid,uuid,uuid,uuid,text) TO service_role;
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

 IF p_accion='consultar' AND p_datos->>'vista'='rep_fuente' THEN
   RETURN public._mcp_rep_fuente(a.org,(p_datos->>'cuenta')::uuid,(p_datos->>'original')::uuid);
 ELSIF p_accion='consultar' AND p_datos->>'vista'='rep_estado' THEN
   RETURN public._mcp_rep_estado(a,p_datos);
 ELSIF p_accion='preparar' AND a.preparar AND p_datos->>'accion'='proponer_rep' THEN
   RETURN public._mcp_rep_preparar(a,p_datos);
 END IF;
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
