-- Segunda versión para un cobro USD aplicado en USD. Un intento de la primera
-- versión conserva la revisión y el flujo originales aun si estaba en curso.
ALTER TABLE public.sustituciones_rep ADD COLUMN fiscal jsonb;
ALTER TABLE public.mcp_propuestas_rep ADD COLUMN fiscal jsonb;
--> statement-breakpoint
-- El motor de Edge lee el XML privado. La base entrega los datos verificables del
-- corte y su huella, sin revelar movimientos de otras cuentas ni credenciales.
CREATE FUNCTION public.rep_fuente_fiscal(p_org uuid,p_pago uuid,p_original uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $$
DECLARE p public.pagos_factura; f public.facturas; emisor text; dof public.tipos_cambio_dof;
 banco jsonb; mov uuid; cuenta uuid; fecha_mov date; conflicto boolean; invalida boolean; nc_invalida boolean;
 fuente jsonb; importe_nc numeric; importe_previo numeric; cantidad integer;
 historial jsonb; notas jsonb; aplicaciones jsonb; cierre date;
BEGIN
 PERFORM pg_advisory_xact_lock_shared(hashtextextended('cierre-contable:'||p_org::text,0));
 SELECT q.* INTO STRICT p FROM public.pagos_factura q
  WHERE q.id=p_pago AND q.organization_id=p_org AND q.deleted_at IS NULL AND q.moneda='USD'
    AND upper(q.uuid_rep)=upper(p_original::text) AND q.estado_rep='Timbrado'
    AND q.rep_cancellation_status='none' AND q.rep_cancelado_en IS NULL AND q.lote_id IS NULL
    AND q.facturapi_rep_id ~ '^[a-zA-Z0-9_-]+$'
    AND lower(q.rep_xml_backup_path)=p_org::text||'/rep/'||p_original::text||'.xml' FOR SHARE;
 PERFORM FROM public.configuracion c WHERE c.organization_id=p_org AND c.categoria='contabilidad'
    AND c.clave='cierre_periodo_fecha' FOR SHARE;
 cierre:=public.cierre_periodo_fecha(p_org);
 IF p.fecha_pago<=cierre OR p.fecha_pago>public.fecha_negocio_mx() THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
 SELECT x.* INTO STRICT f FROM public.facturas x WHERE x.id=p.factura_id AND x.organization_id=p_org
    AND x.metodo_pago='PPD' AND x.moneda='USD' AND x.ambiente=p.ambiente AND x.evaluacion_fiscal IS NULL
    AND x.deleted_at IS NULL AND x.uuid_fiscal IS NOT NULL AND x.cancelado_en IS NULL AND x.sustituida_por IS NULL
    AND lower(coalesce(x.uuid_estatus_sat,'')) NOT IN ('cancelado','cancelada','cancelled','canceled')
    AND coalesce(x.cancellation_status,'none') IN ('none','rejected','expired')
    AND x.estado IN ('Emitida','Pagada','Vencida','Parcialmente pagada') FOR SHARE;
 SELECT c.facturapi_org_id INTO STRICT emisor FROM public.facturapi_credenciales c
  WHERE c.organization_id=p_org AND nullif(c.facturapi_org_id,'') IS NOT NULL FOR SHARE;
 -- banco_operar toma la cuenta FOR UPDATE antes de aplicar o revertir un reparto.
 SELECT c.id INTO cuenta FROM public.cuentas_bancarias c WHERE c.id=p.cuenta_bancaria_id
  AND c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL AND c.moneda=p.moneda FOR SHARE;
 IF cuenta IS NOT NULL THEN
  PERFORM FROM public.bbva_movimientos b WHERE b.organization_id=p_org AND b.pago_factura_id=p.id
   AND b.deleted_at IS NULL ORDER BY b.id FOR SHARE;
  banco:=public._mcp_rep_banco(p);
  mov:=(banco->>'movimiento')::uuid;
  SELECT b.fecha INTO fecha_mov FROM public.bbva_movimientos b WHERE b.id=mov AND b.organization_id=p_org
   AND b.cuenta_bancaria_id=cuenta AND b.pago_factura_lote_id IS NULL;
 END IF;
 -- Una remesa admite varios cobros. Comprobar cada aplicación y que el conjunto
 -- vigente del abono no exceda su importe, incluso si se repartió en otras filas.
 WITH activas AS (
   SELECT a.id,a.importe,e.id evidencia,e.importe depositado,e.fecha,e.huella,e.origen,
     (SELECT sum(x.importe) FROM public.banco_aplicaciones x WHERE x.evidencia_id=e.id AND x.reverso IS NULL
       AND NOT EXISTS(SELECT FROM public.banco_aplicaciones y WHERE y.reverso=x.id)) asignado,
     (SELECT jsonb_build_object('id',r.id,'bloqueo',r.aclaracion OR r.historica OR r.contraparte IS NOT NULL)
       FROM public.banco_revision r WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1) decision
   FROM public.banco_aplicaciones a JOIN public.banco_evidencias e ON e.id=a.evidencia_id
   WHERE a.movimiento_id=mov AND a.reverso IS NULL AND e.organization_id=p_org AND e.cuenta_id=cuenta
     AND e.moneda=p.moneda::text AND NOT EXISTS(SELECT FROM public.banco_aplicaciones y WHERE y.reverso=a.id)
   FOR SHARE OF a,e
 )
 SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id),coalesce(bool_or(t.fecha<>p.fecha_pago),false),
   coalesce(bool_or(t.asignado>t.depositado OR coalesce((t.decision->>'bloqueo')::boolean,false)),false)
 INTO aplicaciones,conflicto,invalida FROM activas t;
 conflicto:=conflicto OR coalesce(fecha_mov<>p.fecha_pago,false);
 SELECT t.* INTO dof FROM public.tipos_cambio_dof t WHERE t.fecha<=p.fecha_pago
   AND coalesce(t.fecha_publicacion_usd,t.fecha) BETWEEN p.fecha_pago-7 AND p.fecha_pago-1
   AND t.usd_mxn BETWEEN 5 AND 40 ORDER BY t.fecha DESC LIMIT 1 FOR SHARE;
 -- Mismo orden fiscal que la parcialidad. Se excluyen el propio cobro, los
 -- pagos anulados y las notas posteriores al corte de esta aplicación.
 WITH previos AS (
   SELECT q.id,q.fecha_pago,q.created_at,q.updated_at,q.monto_aplicado_factura,q.estado_rep,q.uuid_rep
   FROM public.pagos_factura q WHERE q.factura_id=f.id AND q.organization_id=p_org
    AND q.deleted_at IS NULL AND NOT public.pago_rep_anulado(q.estado_rep)
    AND (q.fecha_pago,q.created_at,q.id)<(p.fecha_pago,p.created_at,p.id) FOR SHARE
 )
 SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id),count(*),coalesce(sum(q.monto_aplicado_factura),0)
 INTO historial,cantidad,importe_previo FROM previos q;
 WITH vigentes AS (
   SELECT n.id,n.updated_at,n.uuid_fiscal,n.monto,n.fecha_emision,n.cancellation_status,
     public._nc_factor_moneda_factura(n.moneda::text,n.tipo_cambio,f.moneda::text,f.tipo_cambio) factor
   FROM public.factura_notas_credito n WHERE n.factura_id=f.id AND n.organization_id=p_org
    AND n.deleted_at IS NULL AND n.estado IN ('Timbrada','Aplicada') AND n.cancelado_en IS NULL
    AND (n.fecha_emision<p.fecha_pago OR (n.fecha_emision=p.fecha_pago AND n.created_at<=p.created_at)) FOR SHARE
 )
 SELECT jsonb_agg(to_jsonb(n) ORDER BY n.id),coalesce(sum(n.monto*n.factor),0),
    coalesce(bool_or(n.factor<=0 OR n.cancellation_status IN ('verifying','pending','accepted')),false)
 INTO notas,importe_nc,nc_invalida FROM vigentes n;
 IF nc_invalida THEN RAISE EXCEPTION 'MCP_REP_ORIGEN'; END IF;
 fuente:=jsonb_build_object('emisor',emisor,'cuenta',cuenta,'movimiento',mov,'abono',banco->'abono',
   'conciliado',coalesce((banco->>'conciliado')::boolean,false) AND fecha_mov IS NOT NULL AND NOT conflicto AND NOT invalida,
   'versionBanco',coalesce(banco->>'versionBanco',encode(sha256(convert_to('sin-aplicacion:'||p_pago,'UTF8')),'hex')),
   'fechaDisputada',conflicto,'dof',CASE WHEN dof.fecha IS NOT NULL THEN to_jsonb(dof) END,'numeroPagosPrevios',cantidad,
   'pagosPrevios',importe_previo,'notasCredito',round(importe_nc,2),
   'factura',jsonb_build_object('uuid_fiscal',f.uuid_fiscal,'moneda',f.moneda,'rfc_cliente',f.rfc_cliente,
    'cliente_id',f.cliente_id,'factura_xml_backup_path',f.factura_xml_backup_path,'total',f.total,
    'tipo_cambio',f.tipo_cambio,'fecha_emision',f.fecha_emision),
   'pago',jsonb_build_object('id',p.id,'organization_id',p.organization_id,'factura_id',p.factura_id,'updated_at',p.updated_at,
    'uuid_rep',p.uuid_rep,'facturapi_rep_id',p.facturapi_rep_id,'rep_xml_backup_path',p.rep_xml_backup_path,
    'fecha_pago',p.fecha_pago,'forma_pago',p.forma_pago,'moneda',p.moneda,'monto',p.monto,
    'monto_aplicado_factura',p.monto_aplicado_factura,'tipo_cambio',p.tipo_cambio,'ambiente',p.ambiente));
 RETURN fuente||jsonb_build_object('versionFuente',encode(sha256(convert_to(jsonb_build_array(
    fuente,f.updated_at,f.estado,cierre,historial,notas,aplicaciones)::text,'UTF8')),'hex'));
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_REP_ORIGEN';
END $$;
--> statement-breakpoint
-- Mantener intacto el lector 0246 para otras monedas y clientes previos.
-- El MCP nunca busca en otra cuenta ni obtiene una propuesta para un intento activo.
CREATE FUNCTION public._mcp_rep_fuente_v2(org_ uuid,cuenta_ uuid,original_ uuid) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pago uuid; fuente jsonb; fiscal boolean;
BEGIN
 SELECT q.id,q.moneda='USD' AND f.moneda='USD' INTO STRICT pago,fiscal FROM public.pagos_factura q JOIN public.facturas f
   ON f.id=q.factura_id AND f.organization_id=q.organization_id
  WHERE q.organization_id=org_ AND q.cuenta_bancaria_id=cuenta_ AND q.deleted_at IS NULL
   AND upper(q.uuid_rep)=upper(original_::text);
 IF NOT fiscal THEN RETURN public._mcp_rep_fuente(org_,cuenta_,original_); END IF;
 fuente:=public.rep_fuente_fiscal(org_,pago,original_);
 IF fuente->>'cuenta' IS DISTINCT FROM cuenta_::text THEN RAISE EXCEPTION 'MCP_REP_ORIGEN'; END IF;
 IF EXISTS(SELECT FROM public.sustituciones_rep s WHERE s.pago_id=pago AND s.fase NOT IN ('finalizada','sin_timbre'))
   THEN RAISE EXCEPTION 'MCP_REP_ACTIVO'; END IF;
 RETURN fuente;
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_REP_ORIGEN';
END $$;
--> statement-breakpoint
-- Las huellas XML las calcula Edge sobre los bytes que descarga del depósito
-- privado. SQL verifica bajo bloqueo las versiones, el corte y el respaldo de TC.
CREATE FUNCTION public._rep_validar_fiscal(d jsonb,fiscal jsonb,manual boolean) RETURNS void
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c jsonb:=fiscal->'calculo'; tc numeric:=(c->>'tipoCambio')::numeric;
 pub text:=coalesce(d#>>'{dof,fecha_publicacion_usd}',d#>>'{dof,fecha}');
BEGIN
 IF d->'conciliado' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'MCP_REP_BANCO' USING ERRCODE='23514'; END IF;
 IF (fiscal->'version'='2'::jsonb AND octet_length(fiscal::text)<=32768
   AND fiscal->>'versionBanco'=d->>'versionBanco' AND fiscal->>'versionFuente'=d->>'versionFuente'
   AND fiscal#>>'{huellas,factura}' ~ '^[a-f0-9]{64}$' AND fiscal#>>'{huellas,original}' ~ '^[a-f0-9]{64}$'
   AND fiscal#>>'{huellas,corte}' ~ '^[a-f0-9]{64}$'
   AND fiscal->'evidencia'=jsonb_build_object('pagosPrevios',d->'pagosPrevios',
     'numeroPagosPrevios',d->'numeroPagosPrevios','notasCredito',d->'notasCredito')
   AND c->'conciliado'='true'::jsonb AND c->>'versionBanco'=d->>'versionBanco'
   AND c->>'fecha'=d#>>'{pago,fecha_pago}'
   AND jsonb_typeof(c->'tipoCambio')='number' AND tc BETWEEN 5 AND 40 AND tc=round(tc,6)
   AND ((c->>'fuente'='DOF · '||pub AND tc=(d#>>'{dof,usd_mxn}')::numeric)
    OR (manual AND c->>'fuente' ~ '^Soporte · [[:alnum:] ._/#()-]{8,120}$'))
   AND jsonb_typeof(c->'grupos')='array' AND jsonb_array_length(c->'diferencias')>0
   AND jsonb_typeof(c->'iva')='number' AND jsonb_typeof(c->'ivaMxn')='number'
   AND (c->>'totalMxn')::numeric=round((d#>>'{pago,monto}')::numeric*tc,2)
   AND d#>'{pago,monto}'=d#>'{pago,monto_aplicado_factura}'
   AND (d->>'pagosPrevios')::numeric+(d->>'notasCredito')::numeric+(d#>>'{pago,monto}')::numeric
      <=(d#>>'{factura,total}')::numeric
   AND lower(d#>>'{factura,factura_xml_backup_path}')=(d#>>'{pago,organization_id}')||'/emitidas/'||
      lower(d#>>'{factura,uuid_fiscal}')||'.xml') IS NOT TRUE
 THEN RAISE EXCEPTION 'MCP_REP_VERSION' USING ERRCODE='23514'; END IF;
END $$;
--> statement-breakpoint
-- Sólo las dos autorizaciones generan actos fiscales. El resto de los pasos
-- continúa sujeto a 0244, sin exigir una propuesta MCP vigente para recuperar.
CREATE FUNCTION public._sustitucion_rep_fiscal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor_ uuid; fuente jsonb;
BEGIN
 IF TG_OP='UPDATE' AND OLD.fiscal IS DISTINCT FROM NEW.fiscal THEN
   RAISE EXCEPTION 'MCP_REP_VERSION' USING ERRCODE='23514';
 END IF;
 IF NEW.fiscal IS NULL THEN
   IF TG_OP='INSERT' AND EXISTS(SELECT FROM public.pagos_factura q JOIN public.facturas f ON f.id=q.factura_id
     WHERE q.id=NEW.pago_id AND q.moneda='USD' AND f.moneda='USD') THEN
     RAISE EXCEPTION 'MCP_REP_VERSION' USING ERRCODE='23514';
   END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='UPDATE' AND NEW.fase<>'cancelando' THEN RETURN NEW; END IF;
 actor_:=CASE WHEN TG_OP='INSERT' THEN NEW.actor ELSE NEW.cancela END;
 PERFORM FROM auth.users u JOIN public.organizations o ON o.id=NEW.organization_id AND o.activo
   WHERE u.id=actor_ AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now()) FOR SHARE OF u,o;
 IF NOT FOUND OR NOT (EXISTS(SELECT FROM public.organization_members m WHERE m.organization_id=NEW.organization_id
     AND m.user_id=actor_ AND m.role::text IN ('admin','admin_org','contador','ejecutivo_cobranza') FOR SHARE)
   OR EXISTS(SELECT FROM public.user_roles r WHERE r.user_id=actor_ AND r.role='super_admin' FOR SHARE)) THEN
   RAISE EXCEPTION 'LC_REP_SUSTITUCION_PERMISO' USING ERRCODE='42501';
 END IF;
 IF NEW.revision !~ '^[a-f0-9]{64}$' OR (NEW.propuesta_mcp IS NOT NULL AND NOT EXISTS(
   SELECT FROM public.mcp_propuestas_rep x WHERE x.id=NEW.propuesta_mcp AND x.fiscal=NEW.fiscal
      AND x.organization_id=NEW.organization_id AND x.pago_id=NEW.pago_id AND x.original=NEW.original
      AND x.revision=NEW.revision FOR SHARE)) THEN
   RAISE EXCEPTION 'MCP_REP_VERSION' USING ERRCODE='23514';
 END IF;
 fuente:=public.rep_fuente_fiscal(NEW.organization_id,NEW.pago_id,NEW.original);
 PERFORM public._rep_validar_fiscal(fuente,NEW.fiscal,NEW.propuesta_mcp IS NULL);
 RETURN NEW;
END $$;
CREATE TRIGGER sustitucion_rep_validar_fiscal BEFORE INSERT OR UPDATE ON public.sustituciones_rep
 FOR EACH ROW EXECUTE FUNCTION public._sustitucion_rep_fiscal();
REVOKE ALL ON FUNCTION public._rep_validar_fiscal(jsonb,jsonb,boolean),public._sustitucion_rep_fiscal(),
 public._mcp_rep_fuente_v2(uuid,uuid,uuid),public.rep_fuente_fiscal(uuid,uuid,uuid)
 FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.rep_fuente_fiscal(uuid,uuid,uuid) TO service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_rep_estado(a public.mcp_accesos, datos jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE p public.pagos_factura; s public.sustituciones_rep; r public.mcp_propuestas_rep;
 orig uuid:=(datos->>'original')::uuid; ct uuid:=(datos->>'cuenta')::uuid; banco jsonb; desactualizada boolean:=false;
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
 IF r.fiscal IS NOT NULL AND r.vence>clock_timestamp() AND s.propuesta_mcp IS DISTINCT FROM r.id THEN
   BEGIN
     desactualizada:=r.fiscal->>'versionFuente' IS DISTINCT FROM
       public._mcp_rep_fuente_v2(a.org,ct,orig)->>'versionFuente';
   EXCEPTION WHEN raise_exception THEN desactualizada:=true; END;
 END IF;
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
    WHEN desactualizada OR upper(p.uuid_rep) IS DISTINCT FROM upper(orig::text) OR p.updated_at<>r.version_pago OR
      r.version_banco IS DISTINCT FROM banco->>'versionBanco' OR (s.fase IS NOT NULL AND s.fase<>'sin_timbre')
    THEN 'desactualizada' ELSE 'pendiente' END);
EXCEPTION WHEN no_data_found OR too_many_rows THEN RAISE EXCEPTION 'MCP_REP_ORIGEN';
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public._mcp_rep_preparar(a public.mcp_accesos, d jsonb) RETURNS jsonb
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r public.mcp_propuestas_rep; fuente jsonb; req uuid:=(d->>'clave')::uuid;
 orig uuid:=(d->>'original')::uuid; ct uuid:=(d->>'cuenta')::uuid;
BEGIN
 IF NOT a.preparar OR num_nonnulls(req,orig,ct,d->>'revision',d->>'versionBanco')<>5 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('rep:'||a.org||orig,0));
 SELECT * INTO r FROM public.mcp_propuestas_rep x WHERE x.acceso=a.id AND x.clave=req;
 IF FOUND THEN
   IF (r.original,r.cuenta,r.revision,r.version_banco,r.fiscal)
      IS DISTINCT FROM (orig,ct,d->>'revision',d->>'versionBanco',d->'fiscal')
    THEN RAISE EXCEPTION 'MCP_CLAVE'; END IF;
 ELSE
   fuente:=public._mcp_rep_fuente_v2(a.org,ct,orig);
   IF fuente ? 'versionFuente' OR d ? 'fiscal' THEN
     PERFORM public._rep_validar_fiscal(fuente,d->'fiscal',false);
   END IF;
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
   INSERT INTO public.mcp_propuestas_rep(acceso,organization_id,pago_id,cuenta,original,clave,revision,version_banco,version_pago,vence,fiscal)
   VALUES(a.id,a.org,(d->>'pago')::uuid,ct,orig,req,d->>'revision',d->>'versionBanco',(d->>'actualizado')::timestamptz,
     least(a.vence,clock_timestamp()+interval '30 minutes'),d->'fiscal') RETURNING * INTO r;
 END IF;
 RETURN public._mcp_rep_estado(a,d||jsonb_build_object('solicitud',r.id));
END $$;
--> statement-breakpoint
-- El enlace no autentica. El servicio JWT comprueba además la organización, el rol fiscal
-- del revisor y la revisión del XML. Se repite esta validación dentro de la reserva.
CREATE OR REPLACE FUNCTION public.mcp_validar_propuesta_rep(p_solicitud uuid,p_org uuid,p_pago uuid,p_original uuid,p_revision text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.mcp_propuestas_rep; k public.mcp_accesos; fuente jsonb;
BEGIN
 SELECT * INTO STRICT r FROM public.mcp_propuestas_rep x WHERE x.id=p_solicitud AND x.organization_id=p_org
   AND x.pago_id=p_pago AND x.original=p_original AND x.revision=p_revision AND x.vence>clock_timestamp();
 SELECT * INTO STRICT k FROM public.mcp_accesos z WHERE z.id=r.acceso AND z.org=p_org AND z.preparar
   AND z.revocado IS NULL AND z.vence>clock_timestamp() FOR SHARE;
 IF k.perfil IS DISTINCT FROM public._mcp_perfil(p_org,k.persona)
    OR EXISTS(SELECT FROM public.sustituciones_rep s WHERE s.propuesta_mcp=r.id) THEN RETURN false; END IF;
 IF r.fiscal IS NULL THEN
   fuente:=public._mcp_rep_fuente(p_org,r.cuenta,p_original);
 ELSE
   fuente:=public._mcp_rep_fuente_v2(p_org,r.cuenta,p_original);
   IF fuente->>'versionFuente' IS DISTINCT FROM r.fiscal->>'versionFuente'
     OR fuente->>'conciliado' IS DISTINCT FROM 'true' THEN RETURN false; END IF;
 END IF;
 RETURN fuente->>'versionBanco'=r.version_banco AND fuente#>>'{pago,id}'=p_pago::text
   AND (fuente#>>'{pago,updated_at}')::timestamptz=r.version_pago AND clock_timestamp()<r.vence;
EXCEPTION WHEN no_data_found OR insufficient_privilege THEN RETURN false;
END $$;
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
 IF p_datos IS NULL OR jsonb_typeof(p_datos)<>'object' OR octet_length(p_datos::text)>
  (CASE WHEN p_accion='preparar' AND a.preparar AND p_datos->>'accion'='proponer_rep'
          AND p_datos#>'{fiscal,version}'='2'::jsonb THEN 32768 ELSE 4096 END) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
 IF cuota->>'ok' IS DISTINCT FROM 'true' THEN RETURN '{"error":"MCP_LIMITE"}'; END IF;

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
