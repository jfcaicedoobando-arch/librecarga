-- Reusar la aprobación del ERP para lotes exactos o una remesa sobre movimientos existentes.
CREATE FUNCTION public._mcp_resumen_vinculos(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 cuenta uuid:=(p_datos->>'cuenta')::uuid; i uuid:=(p_datos->>'statementId')::uuid;
 modo text:=p_datos->>'modo'; nota text:=trim(p_datos->>'motivo'); corte date:=public.cierre_periodo_fecha(p_org);
 hoy date:=public.fecha_negocio_mx(); pedido jsonb:=p_datos->'partidas'; x jsonb;
 c public.cuentas_bancarias; d public.banco_estados; v public.banco_versiones;
 e public.banco_evidencias; m public.bbva_movimientos; r public.banco_revision;
 importe numeric; usado numeric; usado_mov numeric; saldo numeric; fotografia jsonb:='[]';
 fechas date; primera uuid; total numeric:=0; falta numeric;
BEGIN
 IF cuenta IS NULL OR i IS NULL OR modo IS NULL OR modo NOT IN ('exactos','remesa')
   OR coalesce(length(nota),0) NOT BETWEEN 1 AND 400
   OR p_datos-ARRAY['accion','clave','cuenta','statementId','version','modo','motivo','partidas']<>'{}'
   OR jsonb_typeof(pedido) IS DISTINCT FROM 'array' OR jsonb_array_length(pedido) NOT BETWEEN 1 AND 10
   OR EXISTS(SELECT FROM jsonb_array_elements(pedido) z WHERE jsonb_typeof(z) IS DISTINCT FROM 'object'
     OR z-ARRAY['linea','movimiento','importe']<>'{}'
     OR jsonb_typeof(z->'linea') IS DISTINCT FROM 'string' OR jsonb_typeof(z->'movimiento') IS DISTINCT FROM 'string'
     OR (modo='exactos' AND z ? 'importe')
     OR (modo='remesa' AND jsonb_typeof(z->'importe') IS DISTINCT FROM 'number'))
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF jsonb_array_length(pedido) IS DISTINCT FROM (SELECT count(DISTINCT (z->>'movimiento')::uuid)::int
     FROM jsonb_array_elements(pedido) z)
   OR (SELECT count(DISTINCT (z->>'linea')::uuid) FROM jsonb_array_elements(pedido) z) <>
     (CASE WHEN modo='remesa' THEN 1 ELSE jsonb_array_length(pedido) END)
 THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.id=cuenta AND b.organization_id=p_org
   AND b.deleted_at IS NULL AND b.activa AND b.moneda::text IN ('MXN','USD') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.banco_estados b WHERE b.id=i AND b.organization_id=p_org AND b.cuenta_id=c.id
   AND b.moneda=c.moneda::text AND b.motivo_retiro IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF (p_datos->>'version')::int IS DISTINCT FROM d.version THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 SELECT * INTO v FROM public.banco_versiones b WHERE b.estado_id=d.id AND b.version=d.version AND b.estado='verified';
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 FOR x IN SELECT z FROM jsonb_array_elements(pedido) z ORDER BY (z->>'movimiento')::uuid LOOP
   SELECT * INTO e FROM public.banco_evidencias b WHERE b.id=(x->>'linea')::uuid AND b.organization_id=p_org
     AND b.cuenta_id=c.id AND b.origen=d.digest AND b.moneda=d.moneda;
   IF NOT FOUND OR NOT EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') f(id uuid,date date,amount numeric)
     WHERE f.id=e.id AND f.date=e.fecha AND f.amount=e.importe)
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   SELECT b.* INTO m FROM public.bbva_movimientos b WHERE b.id=(x->>'movimiento')::uuid
     AND b.organization_id=p_org AND b.cuenta_bancaria_id=c.id AND b.deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF least(e.fecha,m.fecha)<c.fecha_saldo_inicial OR least(e.fecha,m.fecha)<=corte
     OR greatest(e.fecha,m.fecha)>hoy
   THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
   SELECT * INTO r FROM public.banco_revision b WHERE b.evidencia_id=e.id ORDER BY b.id DESC LIMIT 1;
   IF coalesce(r.aclaracion,false) OR coalesce(r.historica,false) OR r.contraparte IS NOT NULL
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0) INTO usado
     FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
   SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0) INTO usado_mov
     FROM public.banco_aplicaciones a WHERE a.movimiento_id=m.id;
   IF modo='exactos' THEN
     -- Reutilizar los requisitos de coincidencia única e importe exacto del vínculo individual.
     PERFORM public._mcp_resumen_0220(p_org,jsonb_build_object('accion','vincular','linea',e.id,
       'destino',m.id,'motivo',nota,'clave',p_datos->>'clave'));
     importe:=abs(e.importe);
   ELSE
     importe:=(x->>'importe')::numeric;
     IF importe<=0 OR importe<>round(importe,2) OR importe>=1e12 THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
   END IF;
   IF sign(e.importe)<>sign(m.abono-m.cargo) OR importe+usado_mov>abs(m.abono-m.cargo)
      OR importe+usado+(CASE WHEN modo='remesa' THEN total ELSE 0 END)>abs(e.importe)
   THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
   falta:=abs(e.importe)-usado-importe;
   fotografia:=fotografia||jsonb_build_array(jsonb_build_object('linea',e.id,'movimiento',m.id,'fecha',e.fecha,
     'fechaMovimiento',m.fecha,'importe',importe,'importeBanco',e.importe,'remanenteBanco',falta,
     'remanenteAuxiliar',abs(m.abono-m.cargo)-usado_mov-importe,
     'motivo',nota,'version',(SELECT b.xmin::text FROM public.bbva_movimientos b WHERE b.id=m.id),
     'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,usado_mov)));
   fechas:=least(fechas,e.fecha);
   primera:=coalesce(primera,e.id);
   total:=total+importe;
 END LOOP;
 RETURN jsonb_build_object('accion','vinculos','empresa',(SELECT nombre FROM public.organizations WHERE id=p_org),
   'cuenta',c.id,'banco',c.banco,'ultimos',right(regexp_replace(coalesce(c.numero_cuenta,c.clabe,''),'[^0-9]','','g'),4),
   'fecha',fechas,'linea',primera,'referencia','','importe',total,'moneda',c.moneda,
   'destino',NULL,'documento',NULL,'tercero',NULL,'forma',NULL,'metodo',NULL,'tipoCambio',NULL,
   'saldo',saldo,'saldoFinal',saldo,'cartera',NULL,'carteraFinal',NULL,'motivo',nota,
   'naturaleza','Vínculos','soporte','Estado bancario verificado','statementId',d.id,'versionDocumento',d.version,
   'modo',modo,'remanenteRemesa',CASE WHEN modo='remesa' THEN abs(e.importe)-usado-total END,'partidas',fotografia);
END $$;
REVOKE ALL ON FUNCTION public._mcp_resumen_vinculos(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
ALTER FUNCTION public._mcp_resumen(uuid,jsonb) RENAME TO _mcp_resumen_0220;
CREATE FUNCTION public._mcp_resumen(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF p_datos->>'accion'='vinculos' THEN RETURN public._mcp_resumen_vinculos(p_org,p_datos); END IF;
 RETURN public._mcp_resumen_0220(p_org,p_datos);
END $$;
REVOKE ALL ON FUNCTION public._mcp_resumen(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo el ERP decide. La misma operación confirma el lote entero o revierte ante cualquier cambio.
ALTER FUNCTION public._mcp_aplicar(public.mcp_solicitudes) RENAME TO _mcp_aplicar_0220;
CREATE FUNCTION public._mcp_aplicar(p_s public.mcp_solicitudes)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb:=p_s.resumen;
BEGIN
 IF r->>'accion' IS DISTINCT FROM 'vinculos' THEN RETURN public._mcp_aplicar_0220(p_s); END IF;
 IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
   OR NOT public.rls_tenant_scope_ok(p_s.org) OR NOT public.es_escritor_financiero(auth.uid())
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM public.banco_operar(p_s.cuenta,'confirmar',jsonb_build_object('solicitud',p_s.id,
   'modo',r->>'modo','partidas',r->'partidas'));
 RETURN jsonb_build_object('vinculos',(SELECT jsonb_agg(jsonb_build_object(
   'id',a.id,'linea',a.evidencia_id,'movimiento',a.movimiento_id,'importe',a.importe) ORDER BY a.id)
   FROM public.banco_aplicaciones a WHERE a.solicitud=p_s.id));
END $$;
REVOKE ALL ON FUNCTION public._mcp_aplicar(public.mcp_solicitudes) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- El bloqueo de la cuenta tomado al calcular la fotografía también serializa esta comprobación.
DO $vigentes$
DECLARE
 cuerpo text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 anterior text:=$a$res:=public._mcp_resumen(a.org,p_datos);$a$;
 nuevo text:=$b$res:=public._mcp_resumen(a.org,p_datos);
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
     ) THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;$b$;
BEGIN
 IF cardinality(string_to_array(cuerpo,anterior))<>2 THEN RAISE EXCEPTION 'Definición inesperada de mcp_servicio'; END IF;
 EXECUTE replace(cuerpo,anterior,nuevo);
END $vigentes$;
--> statement-breakpoint
DO $devolver$
DECLARE cuerpo text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure); cambio record;
BEGIN
 FOR cambio IN SELECT * FROM (VALUES
   ($a$NOT IN ('detalle','aprobar','rechazar')$a$,$b$NOT IN ('detalle','aprobar','rechazar','devolver')$b$),
   ($a$IN ('aprobar','rechazar')$a$,$b$IN ('aprobar','rechazar','devolver')$b$),
   ($a$CASE WHEN p_accion='aprobar' THEN 'registrada' ELSE 'rechazada' END$a$,
    $b$CASE p_accion WHEN 'aprobar' THEN 'registrada' WHEN 'devolver' THEN 'devuelta' ELSE 'rechazada' END$b$)
 ) AS c(anterior,nuevo) LOOP
   IF cardinality(string_to_array(cuerpo,cambio.anterior))<>2 THEN RAISE EXCEPTION 'Definición inesperada de mcp_erp'; END IF;
   cuerpo:=replace(cuerpo,cambio.anterior,cambio.nuevo);
 END LOOP;
 EXECUTE cuerpo;
END $devolver$;
