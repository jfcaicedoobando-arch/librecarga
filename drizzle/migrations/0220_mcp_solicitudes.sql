-- Credenciales limitadas a una empresa. El token opaco no es una sesión Supabase.
CREATE TABLE public.mcp_accesos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), org uuid NOT NULL REFERENCES public.organizations,
 persona uuid NOT NULL, perfil jsonb NOT NULL, huella text UNIQUE NOT NULL,
 preparar boolean NOT NULL, creado timestamptz NOT NULL DEFAULT now(),
 vence timestamptz NOT NULL, revocado timestamptz
);
CREATE INDEX mcp_accesos_persona ON public.mcp_accesos(org,persona,vence);
CREATE TABLE public.mcp_solicitudes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), acceso uuid NOT NULL REFERENCES public.mcp_accesos,
 org uuid NOT NULL REFERENCES public.organizations, persona uuid NOT NULL,
 cuenta uuid NOT NULL REFERENCES public.cuentas_bancarias, clave uuid NOT NULL,
 datos jsonb NOT NULL, resumen jsonb NOT NULL, version text NOT NULL,
 creada timestamptz NOT NULL DEFAULT now(), vence timestamptz NOT NULL,
 acuse jsonb, UNIQUE(org,persona,clave)
);
CREATE INDEX mcp_solicitudes_cuenta ON public.mcp_solicitudes(org,persona,cuenta,creada DESC);
ALTER TABLE public.mcp_accesos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mcp_solicitudes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mcp_accesos,public.mcp_solicitudes FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La baja y nueva alta de un permiso tampoco revalidan una credencial antigua.
CREATE FUNCTION public._mcp_perfil(p_org uuid,p_actor uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE perfil jsonb; roles jsonb;
BEGIN
 SELECT jsonb_build_object('miembro',m.id,'rol',m.role,'empresa',c.company,'rfc',c.rfc) INTO perfil
 FROM public.organization_members m JOIN public.organizations o ON o.id=m.organization_id
 JOIN public.lp_connections c ON c.org=o.id JOIN auth.users u ON u.id=m.user_id
 WHERE m.organization_id=p_org AND o.activo AND c.conciliacion_2027 AND m.user_id=p_actor
 AND c.state IN ('active','paused') AND NOT c.suspended AND NOT c.remote_suspended
 AND c.company IS NOT NULL AND c.credential IS NOT NULL
 AND u.deleted_at IS NULL AND (u.banned_until IS NULL OR u.banned_until<=now())
 AND m.role::text IN ('admin','admin_org','contador','tesorero') FOR SHARE OF m,o,c,u;
 IF perfil IS NULL OR NOT public.es_escritor_financiero(p_actor) THEN
   RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) INTO roles FROM (
   SELECT id,role FROM public.user_roles WHERE user_id=p_actor FOR SHARE
 ) r;
 IF roles IS NULL THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 RETURN perfil||jsonb_build_object('roles',roles);
END $$;
REVOKE ALL ON FUNCTION public._mcp_perfil(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El ERP y la preparación usan esta misma fotografía. No se recibe monto, saldo,
-- fecha ni referencia del asistente: los determina la línea bancaria.
CREATE FUNCTION public._mcp_resumen(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 e public.banco_evidencias; c public.cuentas_bancarias; r public.banco_revision;
 accion text:=p_datos->>'accion'; objetivo uuid:=(p_datos->>'destino')::uuid;
 fecha_cierre date; saldo numeric; cartera numeric; tercero text; folio text; version_doc text;
 tc numeric:=(p_datos->>'tipoCambio')::numeric; cantidad int; candidato uuid;
 version_cuenta text; fecha_doc date; variante text;
BEGIN
 IF accion IS NULL OR accion NOT IN ('aclarar','vincular','cobro','pago') OR
   (accion='aclarar')<>(objetivo IS NULL) OR length(trim(coalesce(p_datos->>'motivo',''))) NOT BETWEEN 1 AND 400 OR
   (p_datos-ARRAY['accion','linea','destino','motivo','tipoCambio','clave'])<>'{}'
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO e FROM public.banco_evidencias WHERE id=(p_datos->>'linea')::uuid AND organization_id=p_org;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias WHERE id=e.cuenta_id AND organization_id=p_org
   AND activa AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND OR e.moneda IS DISTINCT FROM c.moneda::text THEN RAISE EXCEPTION 'MCP_CUENTA'; END IF;
 SELECT xmin::text INTO version_cuenta FROM public.cuentas_bancarias WHERE id=c.id;
 fecha_cierre:=public.cierre_periodo_fecha(p_org);
 IF e.fecha<=fecha_cierre OR e.fecha>public.fecha_negocio_mx() THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
 SELECT * INTO r FROM public.banco_revision WHERE evidencia_id=e.id ORDER BY id DESC LIMIT 1;
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id
   AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones t WHERE t.reverso=a.id))
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF accion<>'aclarar' THEN
   IF r.aclaracion OR coalesce((to_jsonb(r)->>'historica')::boolean,false) OR to_jsonb(r)->>'contraparte' IS NOT NULL OR trim(e.referencia)='' OR (SELECT count(*) FROM public.banco_evidencias b
     WHERE b.cuenta_id=c.id AND b.importe=e.importe AND b.fecha=e.fecha AND lower(trim(b.referencia))=lower(trim(e.referencia)))<>1
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   SELECT count(*),min(m.id::text)::uuid INTO cantidad,candidato FROM public.bbva_movimientos m
    WHERE m.organization_id=p_org AND m.cuenta_bancaria_id=c.id AND m.deleted_at IS NULL AND m.fecha=e.fecha
      AND m.abono-m.cargo=e.importe AND lower(trim(m.referencia))=lower(trim(e.referencia));
   IF accion='vincular' THEN
     IF cantidad<>1 OR candidato<>objetivo THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
     SELECT m.xmin::text INTO version_doc FROM public.bbva_movimientos m WHERE m.id=objetivo AND m.deleted_at IS NULL
       AND m.organization_id=p_org AND m.cuenta_bancaria_id=c.id AND m.fecha=e.fecha AND m.abono-m.cargo=e.importe
       AND lower(trim(m.referencia))=lower(trim(e.referencia)) FOR UPDATE;
     IF NOT FOUND OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=objetivo
       AND a.reverso IS NULL AND NOT EXISTS(SELECT FROM public.banco_aplicaciones t WHERE t.reverso=a.id))
     THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   ELSIF cantidad<>0 OR EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=p_org
     AND m.cuenta_bancaria_id=c.id AND m.deleted_at IS NULL AND m.abono-m.cargo=e.importe
     AND (m.fecha=e.fecha OR lower(trim(m.referencia))=lower(trim(e.referencia))))
   THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 END IF;
 IF accion IN ('cobro','pago') THEN
   IF (accion='cobro')<>(e.importe>0) OR e.fecha<c.fecha_saldo_inicial OR
     e.moneda NOT IN ('MXN','USD') OR (e.moneda='MXN' AND coalesce(tc,1)<>1) OR
     (e.moneda='USD' AND (tc IS NULL OR tc<=1 OR tc>=1000 OR tc<>round(tc,6))) OR
     (accion='pago' AND saldo+e.importe<0)
   THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
   tc:=coalesce(tc,1);
   IF accion='cobro' THEN
     SELECT f.numero,f.cliente_nombre,f.xmin::text,f.fecha_emision,f.metodo_pago::text
       INTO folio,tercero,version_doc,fecha_doc,variante FROM public.facturas f
       WHERE f.id=objetivo AND f.organization_id=p_org AND f.deleted_at IS NULL AND f.moneda::text=e.moneda
       AND f.estado IN ('Emitida','Vencida','Parcialmente pagada') AND f.cancelacion_solicitada_en IS NULL FOR UPDATE;
     IF version_doc IS NULL THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
     IF EXISTS(SELECT FROM public.pagos_factura p WHERE p.factura_id=objetivo AND p.deleted_at IS NULL
       AND NOT public.pago_rep_anulado(p.estado_rep) AND p.monto=e.importe AND
       (p.fecha_pago=e.fecha OR lower(trim(p.referencia))=lower(trim(e.referencia)))) THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
     IF version_doc IS NOT NULL THEN cartera:=public._saldo_factura_calc(objetivo); END IF;
   ELSE
     SELECT coalesce(f.folio_proveedor,f.folio_interno),f.proveedor_nombre,f.xmin::text,f.fecha_emision
       INTO folio,tercero,version_doc,fecha_doc FROM public.proveedor_facturas f
       WHERE f.id=objetivo AND f.organization_id=p_org AND f.deleted_at IS NULL AND f.moneda::text=e.moneda
       AND f.estado<>'Cancelada' AND f.estado_aprobacion='aprobada' FOR UPDATE;
     IF version_doc IS NULL THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
     IF EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=objetivo AND p.deleted_at IS NULL
       AND p.monto=-e.importe AND (p.fecha_pago=e.fecha OR lower(trim(p.referencia))=lower(trim(e.referencia))))
     THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
     SELECT v.saldo INTO cartera FROM public.v_proveedor_facturas_saldo v
       WHERE v.organization_id=p_org AND v.proveedor_factura_id=objetivo;
   END IF;
   IF version_doc IS NULL OR fecha_doc IS NULL OR e.fecha<fecha_doc OR cartera IS NULL OR cartera<abs(e.importe)
   THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
 ELSIF tc IS NOT NULL THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 RETURN jsonb_build_object('empresa',(SELECT nombre FROM public.organizations WHERE id=p_org),
   'accion',accion,'cuenta',c.id,'banco',c.banco,'ultimos',right(coalesce(c.numero_cuenta,c.clabe,''),4),
   'fecha',e.fecha,'linea',e.id,'referencia',e.referencia,'importe',e.importe,'moneda',e.moneda,
   'destino',objetivo,'documento',folio,'tercero',tercero,'forma',CASE WHEN accion='pago' THEN 'Transferencia' WHEN accion='cobro' THEN '03' END,
   'metodo',variante,'tipoCambio',tc,'saldo',saldo,'saldoFinal',saldo+CASE WHEN accion IN ('cobro','pago') THEN e.importe ELSE 0 END,
   'cartera',cartera,'carteraFinal',cartera-abs(e.importe),'motivo',trim(p_datos->>'motivo'),
   'versionCuenta',version_cuenta,'versionDocumento',version_doc,'revision',r.id,'historica',coalesce((to_jsonb(r)->>'historica')::boolean,false),'cierre',fecha_cierre,
   'naturaleza',coalesce(r.naturaleza,'Por identificar'),'soporte',coalesce(r.soporte,'Por revisar'),
   'aplicaciones',(SELECT count(*) FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id OR a.movimiento_id=objetivo));
END $$;
REVOKE ALL ON FUNCTION public._mcp_resumen(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Lectura acotada sin PDF, XML, credenciales ni números completos de cuenta.
CREATE FUNCTION public._mcp_consulta(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
#variable_conflict use_variable
DECLARE
 cuenta uuid:=(p_datos->>'cuenta')::uuid; inicio date:=(p_datos->>'inicio')::date;
 fin date:=(p_datos->>'fin')::date; pagina int:=coalesce((p_datos->>'pagina')::int,0);
 moneda text; resumen jsonb; lineas jsonb; folio text:=trim(p_datos->>'folio');
BEGIN
 IF cuenta IS NULL THEN
   RETURN jsonb_build_object('cuentas',coalesce((SELECT jsonb_agg(jsonb_build_object('id',c.id,'banco',c.banco,
     'moneda',c.moneda,'ultimos',right(coalesce(c.numero_cuenta,c.clabe,''),4)) ORDER BY c.id)
     FROM public.cuentas_bancarias c WHERE c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL),'[]'));
 END IF;
 SELECT c.moneda::text INTO moneda FROM public.cuentas_bancarias c WHERE c.id=cuenta
   AND c.organization_id=p_org AND c.activa AND c.deleted_at IS NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF folio IS NOT NULL THEN
   IF length(folio) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   RETURN jsonb_build_object('documentos',coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM (
     SELECT 'cobro' AS accion,f.id,f.numero AS folio,f.fecha_emision AS fecha,f.cliente_nombre AS tercero,f.estado::text,
       f.moneda::text,public._saldo_factura_calc(f.id) AS saldo FROM public.facturas f WHERE f.organization_id=p_org
       AND f.numero=folio AND f.deleted_at IS NULL
     UNION ALL SELECT 'pago',p.id,p.folio_proveedor,p.fecha_emision,p.proveedor_nombre,p.estado_aprobacion::text,
       p.moneda::text,v.saldo FROM public.proveedor_facturas p JOIN public.v_proveedor_facturas_saldo v
       ON v.proveedor_factura_id=p.id AND v.organization_id=p_org WHERE p.organization_id=p_org
       AND (p.folio_proveedor=folio OR p.folio_interno=folio) AND p.deleted_at IS NULL LIMIT 20
   ) x),'[]'));
 END IF;
 IF inicio IS NULL OR fin IS NULL OR fin-inicio NOT BETWEEN 0 AND 365 OR pagina NOT BETWEEN 0 AND 9999
 THEN RAISE EXCEPTION 'MCP_RANGO'; END IF;
 SELECT jsonb_agg(to_jsonb(x) ORDER BY x.mes) INTO resumen FROM (
   SELECT to_char(e.fecha,'YYYY-MM') AS mes,count(*) AS filas,
     coalesce(sum(e.importe) FILTER(WHERE e.importe>0),0) AS abonos,
     coalesce(sum(-e.importe) FILTER(WHERE e.importe<0),0) AS cargos
   FROM public.banco_evidencias e WHERE e.cuenta_id=cuenta AND e.organization_id=p_org AND e.fecha BETWEEN inicio AND fin GROUP BY 1
 ) x;
 SELECT jsonb_agg(to_jsonb(x) ORDER BY x.fecha,x.id) INTO lineas FROM (
   SELECT e.id,e.fecha,e.referencia,e.importe,
     (SELECT r.aclaracion FROM public.banco_revision r WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1) AS aclaracion,
     (SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
       FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id) AS vinculado,
     (SELECT jsonb_agg(to_jsonb(k)) FROM (
       SELECT m.id,p.estado_rep AS rep FROM public.bbva_movimientos m
       LEFT JOIN public.pagos_factura p ON p.id=m.pago_factura_id AND p.organization_id=p_org AND p.deleted_at IS NULL
       WHERE m.organization_id=p_org AND m.cuenta_bancaria_id=cuenta AND m.deleted_at IS NULL
         AND m.fecha=e.fecha AND m.abono-m.cargo=e.importe AND trim(e.referencia)<>''
         AND lower(trim(m.referencia))=lower(trim(e.referencia)) ORDER BY m.id LIMIT 5
     ) k) AS coincidencias
   FROM public.banco_evidencias e WHERE e.cuenta_id=cuenta AND e.organization_id=p_org
   AND e.fecha BETWEEN inicio AND fin ORDER BY e.fecha,e.id LIMIT 50 OFFSET pagina*50
 ) x;
 RETURN jsonb_build_object('meses',coalesce(resumen,'[]'),'filas',coalesce(lineas,'[]'),'pagina',pagina,'moneda',moneda,'cuenta',cuenta);
END $$;
REVOKE ALL ON FUNCTION public._mcp_consulta(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Único punto de entrada para el adaptador. El hash no es un JWT y no se
-- intercambia por una sesión. Ninguna rama llama al ejecutor financiero.
CREATE FUNCTION public.mcp_servicio(p_huella text,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a public.mcp_accesos; s public.mcp_solicitudes; res jsonb; clave_req uuid; cuota jsonb;
BEGIN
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
REVOKE ALL ON FUNCTION public.mcp_servicio(text,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_servicio(text,text,jsonb) TO service_role;
--> statement-breakpoint
-- Se ejecuta bajo la autorización del ERP. Repite explícitamente las condiciones
-- de escritura de pagos por organización y rol antes de invocar las RPC atómicas.
CREATE FUNCTION public._mcp_aplicar(p_s public.mcp_solicitudes)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 d jsonb:=p_s.resumen; accion text:=d->>'accion'; destino uuid:=(d->>'destino')::uuid;
 fecha date:=(d->>'fecha')::date; importe numeric:=abs((d->>'importe')::numeric);
 moneda text:=d->>'moneda'; tc numeric:=(d->>'tipoCambio')::numeric;
 mov uuid; registro jsonb; revision jsonb; linea jsonb; candidato jsonb; validacion jsonb;
BEGIN
 IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
   OR NOT public.rls_tenant_scope_ok(p_s.org) OR NOT public.es_escritor_financiero(auth.uid())
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF accion='cobro' THEN
   registro:=public.registrar_pago_factura_atomico(destino,fecha,importe,moneda,tc,importe,
     '03',d->>'referencia','Registro desde evidencia bancaria',0,p_s.cuenta,p_s.id);
   mov:=(registro->>'movimiento_id')::uuid;
 ELSIF accion='pago' THEN
   validacion:=public.saldo_factura_proveedor(destino);
   IF validacion->>'flujo_incompleto' IS DISTINCT FROM 'false'
     OR (validacion->>'saldo')::numeric IS DISTINCT FROM (d->>'cartera')::numeric THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   registro:=public.registrar_pago_proveedor_atomico(destino,fecha,importe,moneda,'Transferencia',d->>'referencia',
     p_s.cuenta,'Registro desde evidencia bancaria',CASE WHEN moneda='USD' THEN tc END,NULL,p_s.id);
   mov:=(registro->>'movimiento_id')::uuid;
 ELSIF accion='vincular' THEN mov:=destino;
 ELSIF accion<>'aclarar' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF accion IN ('cobro','pago') AND (mov IS NULL OR registro->>'pago_id' IS NULL OR registro->>'reintento'='true'
    OR public.saldo_cuenta_bancaria(p_s.cuenta) IS DISTINCT FROM (d->>'saldoFinal')::numeric)
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 revision:=public.banco_operar(p_s.cuenta,'revisar',jsonb_build_object('inicio',fecha,'fin',fecha));
 SELECT x INTO STRICT linea FROM jsonb_array_elements(revision->'filas') x WHERE x->>'id'=d->>'linea';
 IF accion='aclarar' THEN
   PERFORM public.banco_operar(p_s.cuenta,'clasificar',jsonb_strip_nulls(jsonb_build_object(
     'linea',d->>'linea','versionLinea',linea->>'versionLinea','naturaleza',d->>'naturaleza',
     'soporte',d->>'soporte','detalle',d->>'motivo','aclaracion',true,'historica',d->'historica')));
 ELSE
   SELECT x INTO STRICT candidato FROM jsonb_array_elements(revision->'movimientos') x WHERE x->>'id'=mov::text;
   PERFORM public.banco_operar(p_s.cuenta,'confirmar',jsonb_build_object('solicitud',p_s.id,'partidas',
     jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('linea',d->>'linea','movimiento',mov,
       'importe',importe,'motivo',d->>'motivo','version',candidato->>'version',
       'versionSaldo',candidato->>'versionSaldo','versionLinea',linea->>'versionLinea')))));
 END IF;
 RETURN jsonb_build_object('pago',registro->>'pago_id','movimiento',mov,
   'vinculo',(SELECT id FROM public.banco_aplicaciones a WHERE a.solicitud=p_s.id AND a.movimiento_id=mov),
   'revision',(SELECT max(id) FROM public.banco_revision WHERE evidencia_id=(d->>'linea')::uuid));
END $$;
REVOKE ALL ON FUNCTION public._mcp_aplicar(public.mcp_solicitudes) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Los tokens MCP nunca llegan aquí. Un usuario sólo consulta o decide sus
-- propias propuestas en el ERP; la URL de revisión no contiene autorizaciones.
CREATE FUNCTION public.mcp_erp(p_org uuid,p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
#variable_conflict use_variable
DECLARE actor uuid:=auth.uid(); perfil jsonb; a public.mcp_accesos; s public.mcp_solicitudes;
 secreto text; actual jsonb; id_req uuid:=(p_datos->>'id')::uuid; resultado jsonb; nota text;
 cuenta uuid:=(p_datos->>'cuenta')::uuid; estado text; puente jsonb;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR actor IS NULL OR p_org IS DISTINCT FROM public.org_scope()
   OR NOT public.conciliacion_habilitada(p_org)
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion='revocar' THEN
   UPDATE public.mcp_accesos SET revocado=coalesce(revocado,clock_timestamp())
    WHERE org=p_org AND persona=actor AND id=id_req;
   RETURN '{"ok":true}';
 END IF;
 perfil:=public._mcp_perfil(p_org,actor);
 IF p_accion='crear' THEN
   IF jsonb_typeof(p_datos->'preparar') IS DISTINCT FROM 'boolean' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   PERFORM pg_advisory_xact_lock(hashtextextended('mcp-acceso:'||actor,0));
   IF (SELECT count(*) FROM public.mcp_accesos WHERE org=p_org AND persona=actor
     AND revocado IS NULL AND vence>clock_timestamp())>=5 THEN RAISE EXCEPTION 'MCP_MAXIMO'; END IF;
   secreto:='lc_mcp_'||encode(extensions.gen_random_bytes(32),'hex');
   INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
    VALUES(p_org,actor,perfil,encode(sha256(convert_to(secreto,'UTF8')),'hex'),
      (p_datos->>'preparar')::boolean,clock_timestamp()+interval '24 hours') RETURNING * INTO a;
   RETURN jsonb_build_object('token',secreto,'id',a.id,'vence',a.vence);
 ELSIF p_accion='bandeja' THEN
   RETURN jsonb_build_object(
    'accesos',coalesce((SELECT jsonb_agg(jsonb_build_object('id',k.id,'preparar',k.preparar,'vence',k.vence) ORDER BY k.vence)
      FROM public.mcp_accesos k WHERE k.org=p_org AND k.persona=actor AND k.revocado IS NULL AND k.vence>clock_timestamp()),'[]'),
    'solicitudes',coalesce((SELECT jsonb_agg(to_jsonb(q)) FROM (
      SELECT x.id,x.creada,x.resumen->>'accion' AS accion,x.resumen->>'fecha' AS fecha,
        coalesce(x.acuse->>'estado',CASE WHEN x.vence<=clock_timestamp() THEN 'vencida'
        WHEN k.revocado IS NOT NULL OR k.perfil<>perfil THEN 'revocada' ELSE 'pendiente' END) AS estado
      FROM public.mcp_solicitudes x JOIN public.mcp_accesos k ON k.id=x.acceso
      WHERE x.org=p_org AND x.persona=actor AND x.cuenta=cuenta ORDER BY x.creada DESC LIMIT 50
    ) q),'[]'));
 END IF;
 SELECT * INTO s FROM public.mcp_solicitudes x WHERE x.id=id_req AND x.org=p_org AND x.persona=actor AND x.cuenta=cuenta FOR UPDATE;
 IF NOT FOUND OR p_accion NOT IN ('detalle','aprobar','rechazar') OR p_accion IS NULL
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF p_accion<>'detalle' AND s.version IS DISTINCT FROM p_datos->>'version' THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF s.acuse IS NULL THEN
   SELECT * INTO a FROM public.mcp_accesos k WHERE k.id=s.acceso AND k.persona=actor AND k.org=p_org AND k.preparar
      AND k.revocado IS NULL AND k.perfil=perfil FOR SHARE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF s.vence<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_VENCIDA'; END IF;
   IF p_accion IN ('aprobar','rechazar') THEN
     nota:=trim(coalesce(p_datos->>'motivo',''));
     IF length(nota) NOT BETWEEN 1 AND 400 THEN RAISE EXCEPTION 'MCP_MOTIVO'; END IF;
     IF p_accion='aprobar' THEN
       actual:=public._mcp_resumen(p_org,s.datos);
       IF actual IS DISTINCT FROM s.resumen OR s.vence<=clock_timestamp() THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
       resultado:=public._mcp_aplicar(s);
     END IF;
     estado:=CASE WHEN p_accion='aprobar' THEN 'registrada' ELSE 'rechazada' END;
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
REVOKE ALL ON FUNCTION public.mcp_erp(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.mcp_erp(uuid,text,jsonb) TO authenticated;
