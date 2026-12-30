-- Propuesta privada del auxiliar. La única escritura bancaria ocurre al
-- confirmar en la sesión humana. Las fichas fiscales son complementarias.
CREATE TABLE public.ag19_depositos (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations,
 autor uuid NOT NULL, acceso uuid REFERENCES public.mcp_accesos,
 clave uuid NOT NULL, linea uuid NOT NULL REFERENCES public.banco_evidencias,
 cuenta uuid NOT NULL REFERENCES public.cuentas_bancarias,
 pedido jsonb NOT NULL, originales jsonb NOT NULL, resumen jsonb NOT NULL,
 creado timestamptz NOT NULL DEFAULT clock_timestamp(),
 vence timestamptz NOT NULL DEFAULT clock_timestamp()+interval '30 minutes',
 confirmado timestamptz, acuse jsonb, aviso bytea, revision_fiscal date,
 UNIQUE (organization_id,autor,clave),
 CHECK ((confirmado IS NULL)=(acuse IS NULL) AND (acuse IS NULL)=(aviso IS NULL))
);
CREATE UNIQUE INDEX ag19_un_abono ON public.ag19_depositos(linea) WHERE acuse IS NOT NULL;
CREATE INDEX ag19_historial ON public.ag19_depositos(organization_id,linea,creado DESC);
ALTER TABLE public.ag19_depositos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ag19_depositos FORCE ROW LEVEL SECURITY;
CREATE POLICY ag19_depositos_scope ON public.ag19_depositos AS RESTRICTIVE TO authenticated
 USING (public.rls_tenant_scope_ok(organization_id)) WITH CHECK (false);
REVOKE ALL ON public.ag19_depositos FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_acceso(empresa uuid,actor uuid)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' AS $$
BEGIN
 IF actor IS NULL OR empresa IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.organizations o JOIN public.lp_connections l ON l.org=o.id
   WHERE o.id=empresa AND o.activo AND lower(trim(o.nombre))='elogistix' AND l.conciliacion_2027)
   OR public.has_any_role_in_org_exact(actor,ARRAY['admin','admin_org','contador','super_admin']::public.app_role[],empresa) IS NOT TRUE
 THEN RAISE EXCEPTION 'AG19_PERMISO' USING ERRCODE='42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public._ag19_acceso(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El corte del estado es mensual aunque el auxiliar tenga movimientos posteriores.
CREATE FUNCTION public._ag19_saldo(empresa uuid,cuenta uuid)
RETURNS numeric LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT coalesce(c.saldo_inicial,0)+coalesce(sum(m.abono-m.cargo),0)
 FROM public.cuentas_bancarias c LEFT JOIN public.bbva_movimientos m ON m.cuenta_bancaria_id=c.id
  AND m.organization_id=c.organization_id AND m.deleted_at IS NULL
  AND m.fecha BETWEEN c.fecha_saldo_inicial AND DATE '2026-08-31'
 WHERE c.id=cuenta AND c.organization_id=empresa GROUP BY c.id,c.saldo_inicial;
$$;
REVOKE ALL ON FUNCTION public._ag19_saldo(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo el servidor resuelve el objeto. Nunca se acepta una ruta elegida por MCP.
CREATE FUNCTION public._ag19_fuentes(empresa uuid,actor uuid,datos jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path='' AS $$
DECLARE cliente uuid:=(datos->>'cliente')::uuid; archivos jsonb:=coalesce(datos->'documentos','[]');
 rutas jsonb; rfc text;
BEGIN
 PERFORM public._ag19_acceso(empresa,actor);
 IF jsonb_typeof(archivos)<>'array' OR jsonb_array_length(archivos)>10 THEN RAISE EXCEPTION 'AG19_DATOS'; END IF;
 IF cliente IS NOT NULL THEN
  SELECT upper(trim(c.rfc)) INTO rfc FROM public.clientes c WHERE c.id=cliente AND c.organization_id=empresa AND c.deleted_at IS NULL;
  IF nullif(rfc,'') IS NULL THEN RAISE EXCEPTION 'AG19_XML'; END IF;
 END IF;
 SELECT coalesce(jsonb_object_agg(d.id,d.archivo),'{}') INTO rutas FROM public.cliente_documentos d
 WHERE d.organization_id=empresa AND d.cliente_id=cliente AND d.deleted_at IS NULL
   AND d.id IN (SELECT value::uuid FROM jsonb_array_elements_text(archivos))
   AND d.archivo LIKE 'clientes/'||cliente::text||'/%' AND d.archivo NOT LIKE '%..%'
   AND lower(d.nombre) LIKE '%.xml' AND d.tamano_bytes BETWEEN 1 AND 1048576;
 IF (SELECT count(*) FROM jsonb_object_keys(rutas))<>jsonb_array_length(archivos) THEN RAISE EXCEPTION 'AG19_XML'; END IF;
 RETURN jsonb_build_object('org',empresa,'actor',actor,'rfcCliente',rfc,'rutas',rutas);
END $$;
REVOKE ALL ON FUNCTION public._ag19_fuentes(uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_resumen(empresa uuid,actor uuid,datos jsonb,xmls jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 c public.cuentas_bancarias; e public.banco_evidencias; r public.banco_revision;
 m public.bbva_movimientos; cliente uuid:=(datos->>'cliente')::uuid; nombre text;
 elegido uuid:=(datos->>'movimiento')::uuid; originales jsonb; h jsonb; doc text;
 cambio numeric:=(datos->>'tipoCambio')::numeric; total numeric:=0; bloqueo text;
 facturas jsonb:='[]'; res jsonb; candidato uuid; motivo text:=btrim(datos->>'motivo');
BEGIN
 PERFORM public._ag19_acceso(empresa,actor);
 IF datos-ARRAY['clave','cuenta','linea','statementId','version','cliente','documentos','movimiento','tipoCambio','motivo']<>'{}'
   OR (datos->>'clave')::uuid IS NULL OR jsonb_typeof(datos->'motivo') IS DISTINCT FROM 'string'
   OR length(motivo) NOT BETWEEN 10 AND 400 OR jsonb_typeof(xmls) IS DISTINCT FROM 'object'
   OR octet_length(xmls::text)>11534336
 THEN RAISE EXCEPTION 'AG19_DATOS'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.id=(datos->>'cuenta')::uuid
   AND b.organization_id=empresa AND b.activa AND b.deleted_at IS NULL AND b.moneda='USD'
   AND upper(trim(b.banco))='BBVA' AND right(regexp_replace(b.numero_cuenta,'[^0-9]','','g'),4)='5614' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AG19_PERMISO'; END IF;
 SELECT b.* INTO e FROM public.banco_evidencias b
 JOIN public.banco_estados d ON d.id=(datos->>'statementId')::uuid AND d.organization_id=b.organization_id
    AND d.cuenta_id=b.cuenta_id AND d.digest=b.origen AND d.moneda=b.moneda AND d.motivo_retiro IS NULL
    AND d.version=(datos->>'version')::int AND b.fecha BETWEEN d.desde AND d.hasta
 JOIN public.banco_versiones v ON v.estado_id=d.id AND v.version=d.version AND v.estado='verified'
 WHERE b.id=(datos->>'linea')::uuid AND b.organization_id=empresa AND b.cuenta_id=c.id
   AND b.importe>0 AND b.moneda='USD' AND b.fecha BETWEEN DATE '2026-08-01' AND DATE '2026-08-31'
   AND EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') x(id uuid,date date,amount numeric)
     WHERE x.id=b.id AND x.date=b.fecha AND x.amount=b.importe) FOR SHARE OF b,d,v;
 IF NOT FOUND OR c.fecha_saldo_inicial IS NULL OR e.fecha<c.fecha_saldo_inicial
    OR e.fecha<=public.cierre_periodo_fecha(empresa) OR e.fecha>public.fecha_negocio_mx()
 THEN RAISE EXCEPTION 'AG19_PERIODO'; END IF;
 SELECT * INTO r FROM public.banco_revision WHERE evidencia_id=e.id ORDER BY id DESC LIMIT 1;
 IF r.aclaracion OR r.historica OR r.contraparte IS NOT NULL OR r.naturaleza='Traspaso'
   OR EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id)
   OR EXISTS(SELECT FROM public.ag19_depositos a WHERE a.linea=e.id AND a.acuse IS NOT NULL)
 THEN RAISE EXCEPTION 'AG19_REVISAR'; END IF;
 -- Una coincidencia excluida, de otra cuenta USD o del mismo identificador
 -- bancario en otra fecha obliga a inspeccionar el apunte antes de darlo de alta.
 FOR candidato IN SELECT b.id FROM public.bbva_movimientos b
 JOIN public.cuentas_bancarias t ON t.id=b.cuenta_bancaria_id AND t.organization_id=empresa AND t.moneda='USD'
 WHERE b.organization_id=empresa AND b.deleted_at IS NULL AND b.abono=e.importe AND b.cargo=0
   AND b.fecha BETWEEN DATE '2026-08-01' AND DATE '2026-08-31'
   AND (b.fecha=e.fecha OR (length(trim(e.referencia))>=6 AND lower(trim(b.referencia))=lower(trim(e.referencia))))
 ORDER BY b.id FOR UPDATE OF b LOOP
   IF elegido IS DISTINCT FROM candidato THEN RAISE EXCEPTION 'AG19_MOVIMIENTO'; END IF;
 END LOOP;
 IF elegido IS NOT NULL THEN
   SELECT * INTO m FROM public.bbva_movimientos b WHERE b.id=elegido AND b.cuenta_bancaria_id=c.id
     AND b.organization_id=empresa AND b.deleted_at IS NULL AND b.fecha=e.fecha AND b.abono=e.importe AND b.cargo=0
     AND num_nonnulls(b.pago_factura_id,b.pago_factura_lote_id,b.pago_proveedor_id,b.pago_proveedor_lote_id,
       b.anticipo_proveedor_id,b.traspaso_id)=0
     AND NOT EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.movimiento_id=b.id) FOR UPDATE;
   IF NOT FOUND OR m.estado_conciliacion::text IS DISTINCT FROM
       (CASE WHEN cliente IS NULL THEN 'Ignorado' ELSE 'Pendiente' END)
   THEN RAISE EXCEPTION 'AG19_MOVIMIENTO'; END IF;
 END IF;
 IF cliente IS NULL THEN
   IF elegido IS NULL OR xmls<>'{}' OR datos ? 'documentos' OR cambio IS NOT NULL THEN RAISE EXCEPTION 'AG19_DATOS'; END IF;
 ELSE
   IF cambio IS NULL OR NOT (cambio>1 AND cambio<1000 AND round(cambio,6)=cambio)
     OR r.naturaleza NOT IN ('Cobro','Por identificar') OR jsonb_typeof(datos->'documentos') IS DISTINCT FROM 'array'
     OR jsonb_array_length(datos->'documentos') NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'AG19_DATOS'; END IF;
   SELECT cte.nombre INTO nombre FROM public.clientes cte WHERE cte.id=cliente AND cte.organization_id=empresa AND cte.deleted_at IS NULL FOR SHARE;
   originales:=public._ag19_fuentes(empresa,actor,datos)->'rutas';
   IF (SELECT count(*) FROM jsonb_object_keys(xmls))<>jsonb_array_length(datos->'documentos') THEN RAISE EXCEPTION 'AG19_XML'; END IF;
   FOR doc IN SELECT value FROM jsonb_array_elements_text(datos->'documentos') ORDER BY value LOOP
     IF NOT (originales ? doc AND xmls ? doc) THEN RAISE EXCEPTION 'AG19_XML'; END IF;
     h:=public._ag19_factura(empresa,cliente,doc::uuid,xmls->>doc);
     IF h->>'moneda'<>'USD' OR (h->>'fecha')::date>e.fecha OR EXISTS (SELECT FROM jsonb_array_elements(facturas) p
        WHERE p->>'uuid'=h->>'uuid' OR p->>'folio'=h->>'folio') THEN RAISE EXCEPTION 'AG19_XML'; END IF;
     total:=total+(h->>'total')::numeric;
     bloqueo:=coalesce(bloqueo,h->>'bloqueo');
     facturas:=facturas||jsonb_build_array(h);
   END LOOP;
   IF total<>e.importe THEN bloqueo:='La suma de los XML difiere del abono. Revisa el desglose del ordenante.'; END IF;
 END IF;
 res:=jsonb_build_object('linea',e.id,'cuenta',c.id,'fecha',e.fecha,'moneda',e.moneda,'importe',e.importe,
   'modo',CASE WHEN cliente IS NULL THEN 'ignorado' ELSE 'historico' END,'cliente',cliente,'nombreCliente',nombre,
   'tipoCambio',cambio,'movimiento',m.id,'referencia',e.referencia,'referenciaMovimiento',m.referencia,
   'motivo',motivo,'saldo',public._ag19_saldo(empresa,c.id),'efecto',CASE WHEN m.id IS NULL THEN e.importe ELSE 0 END,
   'bloqueo',bloqueo,'facturas',facturas,'versionLinea',public.banco_version_linea(e),'conceptoIgnorado',CASE WHEN cliente IS NULL THEN m.concepto END,'motivoIgnorar',m.motivo_ignorar);
 RETURN res||jsonb_build_object('revision',encode(sha256(convert_to(jsonb_build_array(res,datos,public.fecha_negocio_mx(),
   to_jsonb(m),c.fecha_saldo_inicial,c.saldo_inicial,r.id)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION public._ag19_resumen(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_presentar(s public.ag19_depositos)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT s.resumen||jsonb_build_object('id',s.id,'vence',s.vence,'acuse',s.acuse);
$$;
REVOKE ALL ON FUNCTION public._ag19_presentar(public.ag19_depositos) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_preparar(empresa uuid,actor uuid,conexion uuid,datos jsonb,xmls jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.ag19_depositos; res jsonb; intento uuid:=(datos->>'clave')::uuid;
BEGIN
 PERFORM public._ag19_acceso(empresa,actor);
 PERFORM pg_advisory_xact_lock(hashtextextended('ag19:'||empresa||actor||intento,0));
 SELECT * INTO s FROM public.ag19_depositos x WHERE x.organization_id=empresa AND x.autor=actor AND x.clave=intento;
 IF FOUND THEN
   IF s.pedido<>datos OR s.acceso IS DISTINCT FROM conexion OR s.originales IS DISTINCT FROM xmls
     THEN RAISE EXCEPTION 'AG19_CAMBIO'; END IF;
   RETURN public._ag19_presentar(s);
 END IF;
 res:=public._ag19_resumen(empresa,actor,datos,xmls);
 INSERT INTO public.ag19_depositos(organization_id,autor,acceso,clave,linea,cuenta,pedido,originales,resumen)
   VALUES(empresa,actor,conexion,intento,(res->>'linea')::uuid,(res->>'cuenta')::uuid,datos,xmls,res) RETURNING * INTO s;
 RETURN public._ag19_presentar(s);
END $$;
REVOKE ALL ON FUNCTION public._ag19_preparar(uuid,uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- La función Edge usa la identidad y las rutas obtenidas con la sesión del
-- usuario. Ni el navegador ni el modelo pueden aportar XML en lugar del archivo.
CREATE FUNCTION public.ag19_preparar_web(p_org uuid,p_actor uuid,p_datos jsonb,p_xmls jsonb)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT public._ag19_preparar(p_org,p_actor,NULL,p_datos,p_xmls);
$$;
REVOKE ALL ON FUNCTION public.ag19_preparar_web(uuid,uuid,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.ag19_preparar_web(uuid,uuid,jsonb,jsonb) TO service_role;
--> statement-breakpoint
CREATE FUNCTION public._ag19_confirmar(s public.ag19_depositos,datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE res jsonb; v_aviso bytea; m public.bbva_movimientos; recibo jsonb; fila jsonb; ficha jsonb;
 fichas jsonb:='[]'; aplicado uuid; version_mov text; empresa uuid:=s.organization_id;
BEGIN
 IF s.autor IS DISTINCT FROM auth.uid() OR empresa IS DISTINCT FROM public.org_scope()
    OR public.es_escritor_financiero(s.autor) IS NOT TRUE OR datos->>'revision' IS DISTINCT FROM s.resumen->>'revision'
 THEN RAISE EXCEPTION 'AG19_PERMISO'; END IF;
 IF s.acuse IS NOT NULL THEN RETURN public._ag19_presentar(s); END IF;
 IF s.vence<=clock_timestamp() OR (s.acceso IS NOT NULL AND NOT EXISTS(
     SELECT FROM public.mcp_accesos k WHERE k.id=s.acceso AND k.org=empresa AND k.persona=s.autor
     AND k.vence>clock_timestamp() AND k.revocado IS NULL AND k.preparar AND k.perfil=public._mcp_perfil(empresa,s.autor) FOR SHARE))
 THEN RAISE EXCEPTION 'AG19_CAMBIO'; END IF;
 IF datos->'ordenante' IS DISTINCT FROM 'true'::jsonb
    OR (s.resumen->>'modo'='historico' AND datos->'fiscal' IS DISTINCT FROM 'true'::jsonb)
    OR coalesce(length(datos->>'archivo'),0) NOT BETWEEN 20 AND 5700000 THEN RAISE EXCEPTION 'AG19_AVISO'; END IF;
 BEGIN
  v_aviso:=decode(datos->>'archivo','base64');
 EXCEPTION WHEN invalid_parameter_value OR invalid_text_representation THEN RAISE EXCEPTION 'AG19_AVISO';
 END;
 IF octet_length(v_aviso) NOT BETWEEN 16 AND 4194304 OR substring(v_aviso from 1 for 5)<>convert_to('%PDF-','UTF8')
    OR position(convert_to('%%EOF','UTF8') in substring(v_aviso from greatest(1,octet_length(v_aviso)-1024)))=0
 THEN RAISE EXCEPTION 'AG19_AVISO'; END IF;
 res:=public._ag19_resumen(empresa,s.autor,s.pedido,s.originales);
 IF res IS DISTINCT FROM s.resumen OR res->>'bloqueo' IS NOT NULL THEN RAISE EXCEPTION 'AG19_CAMBIO'; END IF;
 FOR fila IN SELECT value FROM jsonb_array_elements(res->'facturas') LOOP
   ficha:=public._ag19_guardar_factura(empresa,s.autor,(res->>'cliente')::uuid,(fila->>'documento')::uuid,
     s.originales->>(fila->>'documento'),fila->>'revision',res->>'motivo');
   fichas:=fichas||jsonb_build_array(ficha->'id');
 END LOOP;
 IF res->>'movimiento' IS NULL THEN
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,hash_dedupe,importado_por)
   VALUES(empresa,s.cuenta,(res->>'fecha')::date,'Cobro ERP anterior · '||left(res->>'nombreCliente',100),
     res->>'referencia',0,(res->>'importe')::numeric,'ag19-'||s.linea,s.autor) RETURNING * INTO m;
 ELSE
   IF res->>'modo'='ignorado' THEN
     -- No se usa la desconciliación genérica, que también limpiaría vínculos.
     UPDATE public.bbva_movimientos SET estado_conciliacion='Pendiente',motivo_ignorar='',conciliado_por=NULL,conciliado_at=NULL
       WHERE id=(res->>'movimiento')::uuid AND organization_id=empresa AND cuenta_bancaria_id=s.cuenta
         AND estado_conciliacion='Ignorado';
     IF NOT FOUND THEN RAISE EXCEPTION 'AG19_CAMBIO'; END IF;
   END IF;
   SELECT * INTO STRICT m FROM public.bbva_movimientos WHERE id=(res->>'movimiento')::uuid AND organization_id=empresa;
 END IF;
 SELECT b.xmin::text INTO version_mov FROM public.bbva_movimientos b WHERE b.id=m.id;
 PERFORM public.banco_operar(s.cuenta,'confirmar',jsonb_build_object('solicitud',s.id,'modo','remesa',
   'partidas',jsonb_build_array(jsonb_build_object('linea',s.linea,'movimiento',m.id,'importe',res->'importe',
     'motivo',res->>'motivo','version',version_mov,'versionLinea',res->>'versionLinea',
     'versionSaldo',public.banco_version_saldo(m,0)))));
 SELECT a.id INTO STRICT aplicado FROM public.banco_aplicaciones a WHERE a.solicitud=s.id AND a.autor=s.autor
    AND a.evidencia_id=s.linea AND a.movimiento_id=m.id AND a.importe=(res->>'importe')::numeric AND a.reverso IS NULL;
 IF s.vence<=clock_timestamp() OR public._ag19_saldo(empresa,s.cuenta) IS DISTINCT FROM
    (res->>'saldo')::numeric+(res->>'efecto')::numeric THEN RAISE EXCEPTION 'AG19_CAMBIO'; END IF;
 recibo:=jsonb_build_object('movimiento',m.id,'aplicacion',aplicado,'fichas',fichas);
 UPDATE public.ag19_depositos SET acuse=recibo,confirmado=clock_timestamp(),aviso=v_aviso,
   revision_fiscal=CASE WHEN res->>'modo'='historico' THEN public.fecha_negocio_mx() END
 WHERE id=s.id RETURNING * INTO s;
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(empresa,s.autor,'ag19_deposito','tesoreria',s.linea,'Depósito revisado',recibo||jsonb_build_object('propuesta',s.id,'modo',res->>'modo'));
 RETURN public._ag19_presentar(s);
END $$;
REVOKE ALL ON FUNCTION public._ag19_confirmar(public.ag19_depositos,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION public.ag19_erp(p_accion text,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE empresa uuid:=public.org_scope(); actor uuid:=auth.uid(); s public.ag19_depositos;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR public.rls_tenant_scope_ok(empresa) IS NOT TRUE
 THEN RAISE EXCEPTION 'AG19_PERMISO' USING ERRCODE='42501'; END IF;
 PERFORM public._ag19_acceso(empresa,actor);
 IF p_accion='fuentes' THEN RETURN public._ag19_fuentes(empresa,actor,p_datos); END IF;
 IF p_accion='consultar' THEN
   RETURN (SELECT coalesce(jsonb_agg(public._ag19_presentar(x) ORDER BY x.creado DESC),'[]')
     FROM public.ag19_depositos x WHERE x.organization_id=empresa AND x.linea=(p_datos->>'linea')::uuid
       AND (x.acuse IS NOT NULL OR (x.autor=actor AND x.vence>clock_timestamp())));
 END IF;
 SELECT * INTO s FROM public.ag19_depositos x WHERE x.id=(p_datos->>'id')::uuid AND x.organization_id=empresa
   AND (x.autor=actor OR x.acuse IS NOT NULL) FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'AG19_PERMISO' USING ERRCODE='42501'; END IF;
 IF p_accion='leer' THEN RETURN public._ag19_presentar(s); END IF;
 IF p_accion='descargar' AND s.aviso IS NOT NULL THEN RETURN to_jsonb(encode(s.aviso,'base64')); END IF;
 IF p_accion='confirmar' THEN RETURN public._ag19_confirmar(s,p_datos); END IF;
 RAISE EXCEPTION 'AG19_DATOS';
END $$;
REVOKE ALL ON FUNCTION public.ag19_erp(text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.ag19_erp(text,jsonb) TO authenticated;
--> statement-breakpoint
CREATE FUNCTION public._ag19_mcp(a public.mcp_accesos,accion text,datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE s public.ag19_depositos; res jsonb;
BEGIN
 PERFORM public._ag19_acceso(a.org,a.persona);
 IF accion='ag19_estado' THEN
   SELECT * INTO s FROM public.ag19_depositos WHERE id=(datos->>'id')::uuid AND organization_id=a.org
     AND autor=a.persona AND acceso=a.id;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO'; END IF;
   res:=public._ag19_presentar(s);
 ELSIF accion='ag19_expediente' THEN
   PERFORM public._ag19_fuentes(a.org,a.persona,datos);
   RETURN jsonb_build_object('cliente',datos->'cliente','documentos',coalesce((
     SELECT jsonb_agg(jsonb_build_object('id',d.id,'fecha',d.fecha_documento,'bytes',d.tamano_bytes,
       'uuidIndicado',lower(substring(d.nombre from '(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'))) ORDER BY d.id)
       FROM public.cliente_documentos d WHERE d.organization_id=a.org AND d.cliente_id=(datos->>'cliente')::uuid
       AND d.deleted_at IS NULL AND lower(d.nombre) LIKE '%.xml' AND d.tamano_bytes BETWEEN 1 AND 1048576),'[]'),
       'facturas',public._ag19_consultar_facturas(a.org,(datos->>'cliente')::uuid));
 ELSIF a.preparar IS NOT TRUE THEN RAISE EXCEPTION 'MCP_ACCESO';
 ELSIF accion='ag19_archivo_contexto' THEN RETURN public._ag19_fuentes(a.org,a.persona,datos)-'rutas';
 ELSIF accion='ag19_fuentes' THEN RETURN public._ag19_fuentes(a.org,a.persona,datos);
 ELSIF accion='ag19_preparar' THEN
   res:=public._ag19_preparar(a.org,a.persona,a.id,datos->'pedido',datos->'originales');
 ELSE RAISE EXCEPTION 'MCP_DATOS'; END IF;
 RETURN res-ARRAY['referencia','referenciaMovimiento','motivo','motivoIgnorar','conceptoIgnorado','nombreCliente','versionLinea'];
END $$;
REVOKE ALL ON FUNCTION public._ag19_mcp(public.mcp_accesos,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
DO $mcp$
DECLARE
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 oauth text:=pg_get_functiondef('public.mcp_oauth_servicio(text,text,text,boolean,text,jsonb)'::regprocedure);
 marca text:=$a$IF p_accion='contexto' THEN RETURN jsonb_build_object('preparar',a.preparar); END IF;$a$;
 permiso text:=$a$IF p_action='preparar' AND NOT (p_prepare IS TRUE AND v_acceso.preparar)$a$;
BEGIN
 IF cardinality(string_to_array(srv,marca))<>2 OR cardinality(string_to_array(oauth,permiso))<>2 THEN RAISE EXCEPTION 'AG19_INCOMPATIBLE'; END IF;
 EXECUTE replace(srv,marca,marca||$b$
 IF p_accion IN ('ag19_archivo_contexto','ag19_fuentes','ag19_preparar','ag19_expediente','ag19_estado') THEN
   IF jsonb_typeof(p_datos) IS DISTINCT FROM 'object' OR octet_length(p_datos::text)>
      (CASE WHEN p_accion='ag19_preparar' THEN 11542528 ELSE 8192 END) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   SELECT public.check_ratelimit('mcp:'||a.org||':'||a.persona,60,60) INTO cuota;
   IF cuota->>'ok' IS DISTINCT FROM 'true' THEN RETURN '{"error":"MCP_LIMITE"}'; END IF;
   RETURN public._ag19_mcp(a,p_accion,p_datos);
 END IF;
$b$);
 EXECUTE replace(oauth,permiso,$b$IF p_action IN ('preparar','ag19_archivo_contexto','ag19_fuentes','ag19_preparar')
   AND NOT (p_prepare IS TRUE AND v_acceso.preparar)$b$);
END $mcp$;
--> statement-breakpoint
-- El reverso individual suprimiría sólo la aplicación, dejando vigentes el
-- aviso y la distribución documental. Mostrar esa dependencia en el detalle.
DO $integridad$
DECLARE
 cuerpo text:=pg_get_functiondef('public.banco_operar(uuid,text,jsonb)'::regprocedure);
 marca text:=$a$'cobros',CASE WHEN num_nonnulls(m.pago_factura_id,m.pago_factura_lote_id)>0 THEN 1 ELSE 0 END$a$;
 reverso text:=$a$importe:=original.importe;$a$;
BEGIN
 IF cardinality(string_to_array(cuerpo,marca))<>2 OR cardinality(string_to_array(cuerpo,reverso))<>2 THEN
  RAISE EXCEPTION 'AG19_BANCO'; END IF;
 cuerpo:=replace(cuerpo,marca,$b$'historicoERP',EXISTS(SELECT FROM public.ag19_depositos hg
      WHERE hg.id=z.solicitud AND hg.organization_id=org AND hg.acuse->>'aplicacion'=z.id::text),$b$||marca);
 EXECUTE replace(cuerpo,reverso,$b$IF EXISTS(SELECT FROM public.ag19_depositos hg WHERE hg.id=original.solicitud
    AND hg.organization_id=org AND hg.acuse->>'aplicacion'=original.id::text) THEN RAISE EXCEPTION 'AG19_REVISAR'; END IF;
       $b$||reverso);
END $integridad$;
--> statement-breakpoint
CREATE INDEX ag19_apunte ON public.ag19_depositos ((acuse->>'movimiento')) WHERE acuse IS NOT NULL;
CREATE FUNCTION public._ag19_proteger_apunte()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF EXISTS(SELECT FROM public.ag19_depositos s WHERE s.acuse IS NOT NULL AND s.acuse->>'movimiento'=OLD.id::text
   AND s.organization_id=OLD.organization_id) THEN RAISE EXCEPTION 'AG19_REVISAR'; END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public._ag19_proteger_apunte() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER ag19_proteger_apunte BEFORE DELETE OR UPDATE OF deleted_at,abono,cargo,fecha,cuenta_bancaria_id,
 organization_id,estado_conciliacion,referencia,pago_factura_id,pago_factura_lote_id,
 pago_proveedor_id,pago_proveedor_lote_id,anticipo_proveedor_id,traspaso_id ON public.bbva_movimientos
 FOR EACH ROW EXECUTE FUNCTION public._ag19_proteger_apunte();
