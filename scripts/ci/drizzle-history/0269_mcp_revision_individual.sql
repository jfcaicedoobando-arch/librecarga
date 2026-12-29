-- Sólo propuestas. La persona selecciona cada pareja completa en el ERP.
-- Se conserva el flujo de saldo, cierre, evidencia, permisos y versión de Tesorería.
CREATE FUNCTION public._mcp_revision_individual(p_org uuid,p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 accion text:=p_datos->>'accion'; nota text:=btrim(p_datos->>'motivo');
 pedido jsonb:=p_datos->'partidas'; par jsonb; item jsonb; base jsonb;
 partidas jsonb:='[]'; suma numeric:=0; signo integer;
 c public.cuentas_bancarias; d public.banco_estados; v public.banco_versiones;
 e public.banco_evidencias; r public.banco_revision; m public.bbva_movimientos;
 saldo numeric; aplicado numeric; referencia text; ref_mov text;
 naturaleza text:=p_datos->>'naturaleza'; soporte text:=p_datos->>'soporte';
BEGIN
 IF (p_datos->>'clave')::uuid IS NULL OR jsonb_typeof(p_datos->'motivo') IS DISTINCT FROM 'string'
    OR length(nota) NOT BETWEEN 10 AND 400 OR jsonb_typeof(p_datos->'version') IS DISTINCT FROM 'number'
    OR (p_datos->>'version')::int<1
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 IF accion='clasificar' THEN
   IF p_datos-ARRAY['accion','clave','cuenta','statementId','version','linea','naturaleza','soporte','motivo']<>'{}'
     OR (p_datos->>'linea')::uuid IS NULL
     OR coalesce(naturaleza,'') NOT IN ('Cobro','Costo','Gasto','Anticipo','Activo','Préstamo','Capital',
       'Terceros','Reintegro','Impuesto','Otro','Comisión bancaria','IVA bancario')
     OR coalesce(soporte,'') NOT IN ('CFDI','Invoice extranjera','Nota relacionada','Contrato','Orden bancaria','Acta','Pedimento','Otro')
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 ELSIF accion='vinculos_individuales' THEN
   IF p_datos-ARRAY['accion','clave','cuenta','statementId','version','partidas','motivo']<>'{}'
     OR jsonb_typeof(pedido) IS DISTINCT FROM 'array' OR jsonb_array_length(pedido) NOT BETWEEN 1 AND 10
     OR EXISTS (SELECT FROM jsonb_array_elements(pedido) j WHERE jsonb_typeof(j)<>'object'
       OR j-ARRAY['linea','movimiento']<>'{}' OR jsonb_typeof(j->'linea') IS DISTINCT FROM 'string'
       OR jsonb_typeof(j->'movimiento') IS DISTINCT FROM 'string')
   THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   IF (SELECT count(DISTINCT (j->>'linea')::uuid) FROM jsonb_array_elements(pedido) j)<>jsonb_array_length(pedido)
     OR (SELECT count(DISTINCT (j->>'movimiento')::uuid) FROM jsonb_array_elements(pedido) j)<>jsonb_array_length(pedido)
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
 ELSE RAISE EXCEPTION 'MCP_DATOS'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.id=(p_datos->>'cuenta')::uuid
   AND b.organization_id=p_org AND b.activa AND b.deleted_at IS NULL AND b.moneda::text IN ('MXN','USD') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO d FROM public.banco_estados b WHERE b.id=(p_datos->>'statementId')::uuid AND b.cuenta_id=c.id
   AND b.organization_id=p_org AND b.moneda=c.moneda::text AND b.motivo_retiro IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 SELECT * INTO v FROM public.banco_versiones b WHERE b.estado_id=d.id AND b.version=d.version AND b.estado='verified' FOR SHARE;
 IF NOT FOUND OR (p_datos->>'version')::int IS DISTINCT FROM d.version THEN RAISE EXCEPTION 'MCP_VERSION'; END IF;
 IF accion='clasificar' THEN
   SELECT * INTO e FROM public.banco_evidencias b WHERE b.id=(p_datos->>'linea')::uuid AND b.organization_id=p_org
     AND b.cuenta_id=c.id AND b.origen=d.digest AND b.moneda=d.moneda AND b.fecha BETWEEN d.desde AND d.hasta;
   IF NOT FOUND OR NOT EXISTS(SELECT FROM jsonb_to_recordset(v.lectura->'lines') f(id uuid,date date,amount numeric)
     WHERE f.id=e.id AND f.date=e.fecha AND f.amount=e.importe)
   THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   IF e.fecha<c.fecha_saldo_inicial OR e.fecha<=public.cierre_periodo_fecha(p_org) OR e.fecha>public.fecha_negocio_mx()
   THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
   SELECT * INTO r FROM public.banco_revision b WHERE b.evidencia_id=e.id ORDER BY b.id DESC LIMIT 1;
   IF r.historica OR r.aclaracion OR r.contraparte IS NOT NULL OR r.naturaleza='Traspaso'
     OR (r.naturaleza=naturaleza AND r.soporte=soporte AND r.detalle=nota)
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   saldo:=public.saldo_cuenta_bancaria(c.id);
   SELECT coalesce(sum(CASE WHEN a.reverso IS NULL THEN a.importe ELSE -a.importe END),0)
     INTO aplicado FROM public.banco_aplicaciones a WHERE a.evidencia_id=e.id;
   IF saldo IS NULL OR aplicado NOT BETWEEN 0 AND abs(e.importe) THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   RETURN jsonb_build_object('accion',accion,'empresa',(SELECT nombre FROM public.organizations WHERE id=p_org),
     'cuenta',c.id,'banco',c.banco,'ultimos',right(regexp_replace(coalesce(c.numero_cuenta,c.clabe,''),'[^0-9]','','g'),4),
     'statementId',d.id,'versionDocumento',d.version,'fecha',e.fecha,'linea',e.id,'versionLinea',public.banco_version_linea(e),
     'referencia',coalesce(e.referencia,''),'importe',e.importe,'moneda',c.moneda,'saldo',saldo,'saldoFinal',saldo,
     'destino',NULL,'documento',NULL,'tercero',NULL,'forma',NULL,'metodo',NULL,'tipoCambio',NULL,'cartera',NULL,'carteraFinal',NULL,
     'naturaleza',coalesce(r.naturaleza,'Por identificar'),'soporte',coalesce(r.soporte,'Por revisar'),'motivo',nota,
     'naturalezaPropuesta',naturaleza,'soportePropuesto',soporte,'remanenteBanco',abs(e.importe)-aplicado);
 END IF;
 -- Una sola aplicación por evidencia y por movimiento. Las remesas existentes
 -- comprueban también permisos de la cuenta, periodos, signos, avisos y saldos.
 FOR par IN SELECT j FROM jsonb_array_elements(pedido) j ORDER BY (j->>'movimiento')::uuid LOOP
   SELECT * INTO e FROM public.banco_evidencias b WHERE b.id=(par->>'linea')::uuid AND b.organization_id=p_org
     AND b.cuenta_id=c.id AND b.origen=d.digest AND b.moneda=d.moneda AND b.fecha BETWEEN d.desde AND d.hasta;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   SELECT * INTO m FROM public.bbva_movimientos b WHERE b.id=(par->>'movimiento')::uuid AND b.organization_id=p_org
     AND b.cuenta_bancaria_id=c.id AND b.deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
   referencia:=nullif(btrim(e.referencia),''); ref_mov:=nullif(btrim(m.referencia),'');
   IF e.fecha<>m.fecha OR e.importe IS DISTINCT FROM m.abono-m.cargo OR e.importe=0 OR signo<>sign(e.importe)
     OR lower(referencia)<>lower(ref_mov) OR num_nonnulls(m.pago_factura_lote_id,m.pago_proveedor_lote_id,m.traspaso_id)>0
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
   signo:=sign(e.importe);
   base:=public._mcp_resumen_vinculos(p_org,jsonb_build_object('accion','vinculos','modo','remesa',
       'cuenta',c.id,'statementId',d.id,'version',d.version,'clave',p_datos->'clave','motivo',nota,
       'partidas',jsonb_build_array(par||jsonb_build_object('importe',abs(e.importe)))));
   item:=base#>'{partidas,0}';
   IF jsonb_array_length(base->'partidas') IS DISTINCT FROM 1 OR (item->>'elegible')::boolean IS NOT TRUE
      OR (item->>'remanenteBanco')::numeric IS DISTINCT FROM 0 OR (item->>'remanenteAuxiliar')::numeric IS DISTINCT FROM 0
      OR (base->>'requiereAviso')::boolean IS NOT FALSE
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   partidas:=partidas||jsonb_build_array(item||jsonb_build_object('referenciaBanco',referencia,'referenciaMovimiento',ref_mov,
     'conceptoMovimiento',m.concepto,'estadoReferencia',CASE WHEN referencia IS NULL OR ref_mov IS NULL THEN 'incompleta' ELSE 'coincide' END));
   suma:=suma+abs(e.importe);
 END LOOP;
 RETURN (base-'remanenteRemesa')||jsonb_build_object('accion',accion,'modo','individuales','partidas',partidas,'importe',suma,
   'linea',partidas#>'{0,linea}','fecha',partidas#>'{0,fecha}');
END $$;
REVOKE ALL ON FUNCTION public._mcp_revision_individual(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Se entra sólo desde la decisión de la persona en mcp_erp. La revalidación
-- completa y los bloqueos del resumen siguen vigentes en la misma transacción.
CREATE FUNCTION public._mcp_aplicar_revision_individual(p_s public.mcp_solicitudes)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r jsonb:=p_s.resumen; j jsonb; vinculos jsonb:='[]'; req uuid; alta uuid; revision bigint;
BEGIN
 IF auth.uid() IS DISTINCT FROM p_s.persona OR public.org_scope() IS DISTINCT FROM p_s.org
   OR (r->>'cuenta')::uuid IS DISTINCT FROM p_s.cuenta OR public.rls_tenant_scope_ok(p_s.org) IS NOT TRUE
   OR public.es_escritor_financiero(auth.uid()) IS NOT TRUE OR p_s.vence<=clock_timestamp()
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF r->>'accion'='clasificar' THEN
   PERFORM public.banco_operar(p_s.cuenta,'clasificar',jsonb_build_object('linea',r->>'linea','versionLinea',r->>'versionLinea',
     'naturaleza',r->>'naturalezaPropuesta','soporte',r->>'soportePropuesto','detalle',r->>'motivo','aclaracion',false));
   SELECT b.id INTO STRICT revision FROM public.banco_revision b WHERE b.evidencia_id=(r->>'linea')::uuid
     AND b.autor=p_s.persona AND b.detalle=r->>'motivo' AND b.naturaleza=r->>'naturalezaPropuesta'
     AND b.soporte=r->>'soportePropuesto' ORDER BY b.id DESC LIMIT 1;
   RETURN jsonb_build_object('revision',revision);
 END IF;
 IF r->>'accion' IS DISTINCT FROM 'vinculos_individuales' THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 -- Cada remesa de una partida tiene su propia clave bancaria. El acuse de
 -- la propuesta es la unidad de idempotencia y reúne todos los vínculos.
 FOR j IN SELECT p FROM jsonb_array_elements(r->'partidas') p LOOP
   req:=gen_random_uuid();
   PERFORM public.banco_operar(p_s.cuenta,'confirmar',jsonb_build_object('solicitud',req,
     'modo','remesa','partidas',jsonb_build_array(j)));
   SELECT a.id INTO STRICT alta FROM public.banco_aplicaciones a WHERE a.solicitud=req AND a.autor=p_s.persona
     AND a.evidencia_id=(j->>'linea')::uuid AND a.movimiento_id=(j->>'movimiento')::uuid
     AND a.importe=(j->>'importe')::numeric AND a.reverso IS NULL;
   vinculos:=vinculos||jsonb_build_array(jsonb_build_object('id',alta,'linea',j->'linea','movimiento',j->'movimiento','importe',j->'importe'));
 END LOOP;
 IF p_s.vence<=clock_timestamp() OR public.saldo_cuenta_bancaria(p_s.cuenta) IS DISTINCT FROM (r->>'saldo')::numeric
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 RETURN jsonb_build_object('vinculos',vinculos);
END $$;
REVOKE ALL ON FUNCTION public._mcp_aplicar_revision_individual(public.mcp_solicitudes) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Extender los puntos existentes conservando sus permisos y comprobaciones.
-- La sesión humana confirma cada pareja concreta, además de la versión.
DO $ag11$
DECLARE
 res text:=pg_get_functiondef('public._mcp_resumen(uuid,jsonb)'::regprocedure);
 aplicar text:=pg_get_functiondef('public._mcp_aplicar(public.mcp_solicitudes)'::regprocedure);
 erp text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 a text:=$a$IF p_datos->>'accion' IS DISTINCT FROM 'traspaso_historico' THEN$a$;
 b text:=$a$IF r->>'accion'='corregir_lote' THEN$a$;
 c text:=$a$actual:=public._mcp_resumen(p_org,s.datos);$a$;
 d text:=$a$(p_datos->>'accion'='vinculos' OR x.datos->>'accion'='vinculos')$a$;
 f text:=$a$THEN public._fx_publicar(s.resumen) ELSE s.resumen END);$a$;
 g text:=$a$'acuse',CASE WHEN s.datos->>'accion'='traspaso_historico'$a$;
BEGIN
 IF cardinality(string_to_array(res,a))<>2 OR cardinality(string_to_array(aplicar,b))<>2
    OR cardinality(string_to_array(erp,c))<>2 OR cardinality(string_to_array(srv,d))<>2
    OR cardinality(string_to_array(srv,f))<>2 OR cardinality(string_to_array(srv,g))<>2
 THEN RAISE EXCEPTION 'LC_0269_MCP'; END IF;
 EXECUTE replace(res,a,$b$IF p_datos->>'accion' IN ('clasificar','vinculos_individuales') THEN
   RETURN public._mcp_revision_individual(p_org,p_datos);
 END IF;
 $b$||a);
 EXECUTE replace(aplicar,b,$b$IF r->>'accion' IN ('clasificar','vinculos_individuales') THEN
   RETURN public._mcp_aplicar_revision_individual(p_s);
 END IF;
 $b$||b);
 EXECUTE replace(erp,c,$b$IF s.datos->>'accion' IN ('clasificar','vinculos_individuales') AND (
           p_datos->'revisionConfirmada' IS DISTINCT FROM 'true'::jsonb OR a.vence<=clock_timestamp()
           OR (s.datos->>'accion'='vinculos_individuales' AND p_datos->'paresConfirmados' IS DISTINCT FROM (
             SELECT jsonb_agg(jsonb_build_object('linea',p->'linea','movimiento',p->'movimiento') ORDER BY n)
             FROM jsonb_array_elements(s.resumen->'partidas') WITH ORDINALITY t(p,n))))
       THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
       $b$||c);
 srv:=replace(srv,d,$b$(p_datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales')
           OR x.datos->>'accion' IN ('vinculos','clasificar','vinculos_individuales'))$b$);
 -- Notas y referencias se muestran en el ERP, nunca en el canal del asistente.
 srv:=replace(srv,g,$b$'acuse',CASE WHEN s.datos->>'accion' IN ('clasificar','vinculos_individuales')
     THEN s.acuse-'motivo' WHEN s.datos->>'accion'='traspaso_historico'$b$);
 EXECUTE replace(srv,f,$b$THEN public._fx_publicar(s.resumen)
     WHEN s.datos->>'accion'='clasificar' THEN s.resumen-ARRAY['motivo','referencia']
     WHEN s.datos->>'accion'='vinculos_individuales' THEN jsonb_set(s.resumen-ARRAY['motivo','referencia'],'{partidas}',
       (SELECT jsonb_agg(p-ARRAY['motivo','referenciaBanco','referenciaMovimiento','conceptoMovimiento'] ORDER BY n)
        FROM jsonb_array_elements(s.resumen->'partidas') WITH ORDINALITY t(p,n)))
     ELSE s.resumen END);$b$);
END $ag11$;

-- Hora de alta en el auxiliar, distinta de la fecha de operación del banco.
DO $capturaBanco$
DECLARE
  cuerpo text := pg_get_functiondef('public._ag09_apunte(public.bbva_movimientos,numeric)'::regprocedure);
  marca text := $p$'estadoConciliacion',m.estado_conciliacion,'cobros',cobros,$p$;
BEGIN
  IF strpos(cuerpo,marca)=0 THEN RAISE EXCEPTION 'APUNTE_INCOMPATIBLE'; END IF;
  IF strpos(cuerpo,'''capturadoEn''')=0 THEN
    EXECUTE replace(cuerpo,marca,marca || $p$'capturadoEn',m.importado_en,$p$);
  END IF;
END $capturaBanco$;
