-- AG06. Un cargo anterior a las facturas sólo se documenta como anticipo.
-- La conexión MCP prepara. La sesión de Tesorería decide el reparto entero.
CREATE FUNCTION mcp_privado.anticipo_partidas(empresa uuid, d jsonb, e public.banco_evidencias)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 item jsonb; f public.proveedor_facturas; importe numeric; saldo numeric; fecha date;
 ids uuid[]:='{}'; suma numeric:=0; filas jsonb:='[]';
BEGIN
 IF jsonb_typeof(d->'aplicaciones') IS DISTINCT FROM 'array'
    OR jsonb_array_length(d->'aplicaciones') NOT BETWEEN 1 AND 10 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(d->'aplicaciones') ORDER BY (value->>'factura')::uuid LOOP
   IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR item-ARRAY['factura','fechaAplicacion','importe']<>'{}'
      OR jsonb_typeof(item->'importe') IS DISTINCT FROM 'number'
      OR jsonb_typeof(item->'fechaAplicacion') IS DISTINCT FROM 'string'
      OR item->>'fechaAplicacion' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      OR jsonb_typeof(item->'factura') IS DISTINCT FROM 'string'
      OR (item->>'factura')::uuid=ANY(ids) THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;
   fecha:=(item->>'fechaAplicacion')::date;
   importe:=(item->>'importe')::numeric;
   IF importe<=0 OR importe>=1e12 OR importe<>round(importe,2) THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
   SELECT * INTO f FROM public.proveedor_facturas x WHERE x.id=(item->>'factura')::uuid
     AND x.organization_id=empresa AND x.proveedor_id=(d->>'proveedor')::uuid
     AND x.embarque_id=(d->>'embarque')::uuid AND x.deleted_at IS NULL AND x.moneda::text=e.moneda
     AND x.estado NOT IN ('Borrador','Cancelada','Pagada') AND x.estado_aprobacion='aprobada'
     AND x.fecha_emision>e.fecha AND x.fecha_emision<=fecha AND fecha<=public.fecha_negocio_mx() FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
   IF EXISTS(SELECT FROM public.proveedor_facturas_conceptos pc
        JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id
        WHERE pc.proveedor_factura_id=f.id AND (pc.organization_id<>empresa OR c.organization_id<>empresa
          OR c.embarque_id IS DISTINCT FROM f.embarque_id OR c.deleted_at IS NOT NULL))
   THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
   SELECT v.saldo INTO saldo FROM public.v_proveedor_facturas_saldo v
     WHERE v.organization_id=empresa AND v.proveedor_factura_id=f.id;
   IF saldo IS NULL OR saldo<importe THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
   IF EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.proveedor_factura_id=f.id
        AND p.organization_id=empresa AND p.deleted_at IS NULL AND NOT p.es_ajuste AND
        (lower(btrim(p.referencia))=lower(btrim(e.referencia)) OR p.fecha_pago=e.fecha
          OR (p.fecha_pago=fecha AND p.moneda=f.moneda AND p.monto=importe)))
   THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
   ids:=array_append(ids,f.id);
   suma:=suma+importe;
   filas:=filas||jsonb_build_array(jsonb_build_object(
     'factura',f.id,'folio',f.folio_interno,'documento',f.folio_proveedor,'emision',f.fecha_emision,
     'fechaAplicacion',fecha,'importe',importe,'saldo',saldo,'saldoFinal',saldo-importe,'actualizada',f.updated_at));
 END LOOP;
 IF suma<>-e.importe THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
 RETURN filas;
END $$;
REVOKE ALL ON FUNCTION mcp_privado.anticipo_partidas(uuid,jsonb,public.banco_evidencias)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Un anticipo disponible sólo se reutiliza si el cargo y su referencia lo identifican
-- sin ambigüedad. Un movimiento previo aislado exige aclaración en el auxiliar.
CREATE FUNCTION mcp_privado.anticipo_origen(empresa uuid,d jsonb,e public.banco_evidencias)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 ant public.anticipos_proveedor; m public.bbva_movimientos;
 ids uuid[]; existente uuid; importe numeric:=-e.importe; enlace uuid; aplicado numeric;
BEGIN
 SELECT array_agg(a.id) INTO ids FROM public.anticipos_proveedor a
 WHERE a.organization_id=empresa AND a.cuenta_bancaria_id=e.cuenta_id AND a.deleted_at IS NULL
   AND ((a.fecha_anticipo=e.fecha AND a.monto=importe) OR
        (a.proveedor_id=(d->>'proveedor')::uuid AND lower(btrim(a.referencia))=lower(btrim(e.referencia))));
 existente:=ids[1];
 IF cardinality(ids)>1 OR (d?'anticipo' AND existente IS DISTINCT FROM (d->>'anticipo')::uuid)
 THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 IF existente IS NOT NULL THEN
   SELECT * INTO ant FROM public.anticipos_proveedor a
   WHERE a.id=existente AND a.organization_id=empresa AND a.cuenta_bancaria_id=e.cuenta_id
    AND a.estado='disponible' AND a.saldo_disponible=importe AND a.monto=importe
    AND a.deleted_at IS NULL AND a.fecha_anticipo=e.fecha AND a.moneda::text=e.moneda
    AND a.proveedor_id=(d->>'proveedor')::uuid AND a.embarque_id=(d->>'embarque')::uuid
    AND lower(btrim(a.referencia))=lower(btrim(e.referencia))
    AND (e.moneda='MXN' OR a.tipo_cambio_usd=(d->>'tipoCambio')::numeric) FOR UPDATE;
   IF NOT FOUND OR EXISTS(SELECT FROM public.anticipos_aplicaciones ap
      WHERE ap.anticipo_id=existente AND ap.deleted_at IS NULL) THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
   SELECT b.* INTO m FROM public.bbva_movimientos b
   WHERE b.anticipo_proveedor_id=existente AND b.organization_id=empresa
     AND b.cuenta_bancaria_id=e.cuenta_id AND b.deleted_at IS NULL AND b.fecha=e.fecha
     AND b.cargo=importe AND b.abono=0 AND b.estado_conciliacion='Conciliado'
     AND lower(btrim(b.referencia))=lower(btrim(e.referencia))
     AND num_nonnulls(b.pago_proveedor_id,b.pago_proveedor_lote_id,b.pago_factura_id,
                      b.pago_factura_lote_id,b.traspaso_id)=0 FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 END IF;
 IF EXISTS(SELECT FROM public.bbva_movimientos b
      WHERE b.organization_id=empresa AND b.cuenta_bancaria_id=e.cuenta_id AND b.deleted_at IS NULL
       AND b.id IS DISTINCT FROM m.id AND ((b.fecha=e.fecha AND b.cargo>0 AND
        (b.cargo=importe OR lower(btrim(b.referencia))=lower(btrim(e.referencia))
         OR b.cargo IN (SELECT (x->>'importe')::numeric FROM jsonb_array_elements(d->'aplicaciones') x)))
         OR b.anticipo_proveedor_id=existente))
 THEN RAISE EXCEPTION 'MCP_EXISTENTE'; END IF;
 -- Un vínculo íntegro al mismo anticipo se conserva. Una división bancaria previa es ambigua.
 SELECT array_agg(a.id),sum(a.importe) INTO ids,aplicado FROM public.banco_aplicaciones a
 WHERE (a.evidencia_id=e.id OR a.movimiento_id=m.id) AND a.reverso IS NULL
   AND NOT EXISTS (SELECT FROM public.banco_aplicaciones z WHERE z.reverso=a.id);
 IF ids IS NOT NULL THEN
   enlace:=ids[1];
   IF cardinality(ids)<>1 OR aplicado<>importe OR NOT EXISTS(SELECT FROM public.banco_aplicaciones a
      WHERE a.id=enlace AND a.movimiento_id=m.id AND a.evidencia_id=e.id)
   THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
 END IF;
 RETURN jsonb_build_object('anticipo',ant.id,'movimiento',m.id,'vinculo',enlace,
   'pendienteBanco',importe-coalesce(aplicado,0),'remanenteBanco',0,
   'versionMovimiento',CASE WHEN m.id IS NOT NULL THEN public.banco_version_saldo(m,coalesce(aplicado,0)) END);
END $$;
REVOKE ALL ON FUNCTION mcp_privado.anticipo_origen(uuid,jsonb,public.banco_evidencias)
 FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
CREATE FUNCTION mcp_privado.anticipo_resumen(empresa uuid,d jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 e public.banco_evidencias; c public.cuentas_bancarias; v public.banco_revision; embarque public.embarques;
 corte date; periodo date; nombre text; tc numeric:=(d->>'tipoCambio')::numeric;
 saldo numeric; filas jsonb; origen jsonb; resumen jsonb;
BEGIN
 IF empresa IS NULL OR d->>'accion' IS DISTINCT FROM 'anticipo_proveedor'
    OR d-ARRAY['accion','clave','cuenta','statementId','version','linea','proveedor','embarque',
               'anticipo','aplicaciones','tipoCambio','soporte','motivo']<>'{}'
    OR jsonb_typeof(d->'version') IS DISTINCT FROM 'number'
    OR jsonb_typeof(d->'motivo') IS DISTINCT FROM 'string' OR length(btrim(d->>'motivo')) NOT BETWEEN 20 AND 400
    OR jsonb_typeof(d->'soporte') IS DISTINCT FROM 'string' OR length(btrim(d->>'soporte')) NOT BETWEEN 12 AND 400
    OR (d?'anticipo' AND jsonb_typeof(d->'anticipo') IS DISTINCT FROM 'string')
    OR (d?'tipoCambio' AND jsonb_typeof(d->'tipoCambio') IS DISTINCT FROM 'number')
 THEN RAISE EXCEPTION 'MCP_DATOS'; END IF;

 SELECT t.cutoff INTO corte FROM public.lp_connections t WHERE t.org=empresa AND t.conciliacion_2027
    AND t.state='paused' AND t.history_month IS NULL FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'LC_PAGO_PAUSA'; END IF;
 SELECT * INTO c FROM public.cuentas_bancarias b WHERE b.organization_id=empresa
    AND b.id=(d->>'cuenta')::uuid AND b.activa AND b.deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.banco_estados t WHERE t.id=(d->>'statementId')::uuid
    AND t.organization_id=empresa AND t.cuenta_id=c.id FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 e:=public._ag09_linea(empresa,d);
 periodo:=public.cierre_periodo_fecha(empresa);
 IF e.fecha<greatest(corte,c.fecha_saldo_inicial) OR e.fecha<=periodo OR e.fecha>=public.fecha_negocio_mx()
 THEN RAISE EXCEPTION 'MCP_PERIODO'; END IF;
 IF e.importe>=0 OR nullif(btrim(e.referencia),'') IS NULL OR e.moneda NOT IN ('USD','MXN')
    OR (e.moneda='USD' AND (tc IS NULL OR tc<=1 OR tc>=1000 OR tc<>round(tc,6)))
    OR (e.moneda='MXN' AND coalesce(tc,1)<>1) THEN RAISE EXCEPTION 'MCP_IMPORTE'; END IF;
 SELECT * INTO v FROM public.banco_revision r WHERE r.evidencia_id=e.id ORDER BY r.id DESC LIMIT 1;
 IF v.historica OR v.aclaracion OR v.contraparte IS NOT NULL OR v.naturaleza NOT IN ('Por identificar','Anticipo','Costo','Gasto')
    OR EXISTS(SELECT FROM public.banco_evidencias b WHERE b.cuenta_id=c.id AND b.id<>e.id
     AND b.fecha=e.fecha AND b.importe=e.importe AND lower(trim(b.referencia))=lower(trim(e.referencia)))
 THEN RAISE EXCEPTION 'MCP_AMBIGUA'; END IF;
 SELECT p.nombre INTO nombre FROM public.proveedores p WHERE p.organization_id=empresa AND p.deleted_at IS NULL
    AND p.id=(d->>'proveedor')::uuid AND p.estado_alta='aprobado' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
 SELECT * INTO embarque FROM public.embarques b WHERE b.organization_id=empresa AND b.deleted_at IS NULL
    AND b.id=(d->>'embarque')::uuid AND b.estado NOT IN ('Borrador','Cancelado','Cerrado') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'MCP_FACTURA'; END IF;
 filas:=mcp_privado.anticipo_partidas(empresa,d,e);
 origen:=mcp_privado.anticipo_origen(empresa,d,e);
 saldo:=public.saldo_cuenta_bancaria(c.id);
 IF saldo IS NULL THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 IF origen->>'anticipo' IS NULL AND saldo+e.importe<0 THEN RAISE EXCEPTION 'LC_CUENTA_SALDO_INSUFICIENTE'; END IF;
 resumen:=origen||jsonb_build_object(
    'accion','anticipo_proveedor','estado','propuesta','cuenta',c.id,'fecha',e.fecha,'linea',e.id,'referencia',e.referencia,
    'statementId',d->'statementId','versionDocumento',d->'version','versionLinea',public.banco_version_linea(e),
    'moneda',e.moneda,'importe',-e.importe,'tipoCambio',coalesce(tc,1),'saldo',saldo,
    'saldoFinal',CASE WHEN origen->>'anticipo' IS NULL THEN saldo+e.importe ELSE saldo END,
    'embarque',embarque.id,'expediente',embarque.expediente,'proveedor',d->'proveedor','tercero',nombre,
    'motivo',btrim(d->>'motivo'),'soporte',btrim(d->>'soporte'),
    'numeroPartidas',jsonb_array_length(filas),'aplicaciones',filas);
 RETURN resumen||jsonb_build_object('version',encode(sha256(convert_to(jsonb_build_array(
    empresa,resumen,embarque.updated_at,c.fecha_saldo_inicial,corte,periodo,e.origen)::text,'UTF8')),'hex'));
END $$;
REVOKE ALL ON FUNCTION mcp_privado.anticipo_resumen(uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Sólo ag06_propuesta llega aquí después de validar al titular, la vigencia, el rol,
-- la empresa y la versión completa recalculada bajo bloqueo de cuenta y facturas.
CREATE FUNCTION mcp_privado.anticipo_aplicar(s public.mcp_solicitudes)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE
 r jsonb:=s.resumen; actor uuid:=auth.uid(); ant public.anticipos_proveedor; mov public.bbva_movimientos;
 enlace uuid:=(r->>'vinculo')::uuid; moneda public.moneda:=(r->>'moneda')::public.moneda;
 item jsonb; ap public.anticipos_aplicaciones; comprobacion jsonb; pagos uuid[]:='{}';
 estado text; acuse jsonb;
BEGIN
 IF actor IS NULL OR actor<>s.persona OR s.org IS DISTINCT FROM public.org_scope()
    OR auth.role() IS DISTINCT FROM 'authenticated' OR public.rls_tenant_scope_ok(s.org) IS NOT TRUE
    OR public.es_escritor_financiero(actor) IS NOT TRUE OR s.vence<=clock_timestamp()
    OR r->>'accion' IS DISTINCT FROM 'anticipo_proveedor' OR s.acuse IS NOT NULL
    OR NOT EXISTS(SELECT FROM public.mcp_accesos k WHERE k.id=s.acceso AND k.org=s.org AND k.persona=actor
      AND k.vence>clock_timestamp() AND k.revocado IS NULL AND k.preparar AND mcp_privado.activa(k))
 THEN RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501'; END IF;
 IF r->>'anticipo' IS NULL THEN
   ant:=public.registrar_anticipo_proveedor((r->>'proveedor')::uuid,(r->>'importe')::numeric,moneda,
      (r->>'fecha')::date,CASE WHEN moneda='USD' THEN (r->>'tipoCambio')::numeric END,
      'Transferencia',r->>'referencia',s.cuenta,r->>'soporte',(r->>'embarque')::uuid,s.id);
 ELSE
   SELECT * INTO STRICT ant FROM public.anticipos_proveedor a WHERE a.id=(r->>'anticipo')::uuid
     AND a.organization_id=s.org AND a.cuenta_bancaria_id=s.cuenta AND a.deleted_at IS NULL;
 END IF;
 IF ant.embarque_id IS DISTINCT FROM (r->>'embarque')::uuid OR ant.saldo_disponible<>(r->>'importe')::numeric
 THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
 SELECT m.* INTO STRICT mov FROM public.bbva_movimientos m WHERE m.organization_id=s.org
   AND m.cuenta_bancaria_id=s.cuenta AND m.anticipo_proveedor_id=ant.id AND m.deleted_at IS NULL
   AND m.fecha=ant.fecha_anticipo AND m.cargo=ant.monto AND m.abono=0 FOR UPDATE;
 IF enlace IS NULL THEN
   PERFORM public.banco_operar(s.cuenta,'confirmar',jsonb_build_object('solicitud',s.id,
     'partidas',jsonb_build_array(jsonb_build_object('linea',r->'linea','movimiento',mov.id,
       'importe',mov.cargo,'motivo',r->>'motivo','versionLinea',r->>'versionLinea',
       'version',(SELECT m.xmin::text FROM public.bbva_movimientos m WHERE m.id=mov.id),
       'versionSaldo',public.banco_version_saldo(mov,0)))));
   SELECT a.id INTO STRICT enlace FROM public.banco_aplicaciones a
     WHERE a.evidencia_id=(r->>'linea')::uuid AND a.movimiento_id=mov.id AND a.solicitud=s.id
       AND a.importe=mov.cargo AND a.autor=actor AND a.reverso IS NULL;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(r->'aplicaciones') LOOP
   comprobacion:=public.saldo_factura_proveedor((item->>'factura')::uuid);
   IF comprobacion->>'flujo_incompleto' IS DISTINCT FROM 'false'
     OR (comprobacion->>'saldo')::numeric IS DISTINCT FROM (item->>'saldo')::numeric
   THEN RAISE EXCEPTION 'MCP_REVISAR'; END IF;
   ap:=public.aplicar_anticipo_a_factura(ant.id,(item->>'factura')::uuid,
       (item->>'importe')::numeric,(item->>'fechaAplicacion')::date,gen_random_uuid());
   pagos:=array_append(pagos,ap.pago_proveedor_id);
   IF (public.saldo_factura_proveedor(ap.proveedor_factura_id)->>'saldo')::numeric
         IS DISTINCT FROM (item->>'saldoFinal')::numeric THEN RAISE EXCEPTION 'LC_PAGO_RESULTADO'; END IF;
 END LOOP;
 IF public.saldo_cuenta_bancaria(s.cuenta) IS DISTINCT FROM (r->>'saldoFinal')::numeric
    OR NOT EXISTS(SELECT FROM public.anticipos_proveedor a WHERE a.id=ant.id
       AND a.organization_id=s.org AND a.saldo_disponible=0 AND a.estado='aplicado_total')
    OR EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.pago_proveedor_id=ANY(pagos) AND m.deleted_at IS NULL)
    OR NOT EXISTS(SELECT FROM public.banco_aplicaciones b WHERE b.id=enlace AND b.movimiento_id=mov.id
       AND b.evidencia_id=(r->>'linea')::uuid AND b.importe=mov.cargo AND b.reverso IS NULL
       AND NOT EXISTS(SELECT FROM public.banco_aplicaciones rev WHERE rev.reverso=b.id))
 THEN RAISE EXCEPTION 'LC_PAGO_RESULTADO'; END IF;
 -- Una aplicación puede completar el cierre automático ordinario. No volver a cerrar.
 SELECT e.estado::text INTO STRICT estado FROM public.embarques e WHERE e.id=ant.embarque_id AND e.organization_id=s.org;
 acuse:=jsonb_build_object('estado','registrado','anticipo',ant.id,'movimiento',mov.id,'vinculo',enlace,
   'linea',r->'linea','importe',ant.monto,'moneda',moneda,'numeroPartidas',cardinality(pagos),
   'remanenteBanco',0,'estadoEmbarque',estado);
 INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
 VALUES(s.org,actor,'aplicar_anticipo_historico','tesoreria',ant.id,r->>'expediente',
   jsonb_build_object('solicitud',s.id,'canal','web','version',s.version,'revisado',true,
                      'aplicaciones',r->'aplicaciones','pagos',pagos,'acuse',acuse));
 RETURN acuse;
END $$;
REVOKE ALL ON FUNCTION mcp_privado.anticipo_aplicar(public.mcp_solicitudes) FROM PUBLIC,anon,authenticated,service_role;
--> statement-breakpoint
-- Mantener los puntos de entrada y permisos originales de AG06. Fallar si el
-- contrato de revisión o de privacidad de una migración anterior ha cambiado.
DO $mcp_anticipo$
DECLARE
 resumen text:=pg_get_functiondef('public._mcp_resumen(uuid,jsonb)'::regprocedure);
 reservar text:=pg_get_functiondef('public._fx_reservar(uuid,jsonb)'::regprocedure);
 erp text:=pg_get_functiondef('public.mcp_erp(uuid,text,jsonb)'::regprocedure);
 decidir text:=pg_get_functiondef('public.ag06_propuesta(uuid,text,text,uuid)'::regprocedure);
 srv text:=pg_get_functiondef('public.mcp_servicio(text,text,jsonb)'::regprocedure);
 a text:=$k$IF p_datos->>'accion'='consolidacion_embarques' THEN$k$;
 b text:=$k$(es_fx OR s.datos->>'accion'='traspaso_historico')$k$;
 c text:=$k$x.datos->>'accion' IN ('pago_historico','traspaso_historico')$k$;
 d text:=$k$s.datos->>'accion' IN ('reasignar','pago_historico','factura_proveedor','traspaso_historico')$k$;
 f text:=$k$s.datos->>'accion' NOT IN ('reasignar','pago_historico','factura_proveedor')$k$;
 g text:=$k$CASE WHEN s.datos->>'accion'='pago_historico'$k$;
 h text:=$k$IF tipo='reasignar' THEN$k$;
 j text:=$k$'acuse',CASE WHEN s.datos->>'accion'='consolidacion_embarques'$k$;
 k text:=$k$'resumen',CASE WHEN s.datos->>'accion'='consolidacion_embarques'$k$;
 l text:=$k$PERFORM public._fx_reservar(a.org,p_datos);$k$;
BEGIN
 IF cardinality(string_to_array(resumen,a))<>2 OR cardinality(string_to_array(reservar,b))<>2
 OR cardinality(string_to_array(erp,c))<>2 OR cardinality(string_to_array(erp,d))<>2
 OR cardinality(string_to_array(decidir,f))<>2 OR cardinality(string_to_array(decidir,g))<>2
 OR cardinality(string_to_array(decidir,h))<>2 OR cardinality(string_to_array(srv,j))<>2
 OR cardinality(string_to_array(srv,k))<>2 OR cardinality(string_to_array(srv,l))<>2
 THEN RAISE EXCEPTION 'AG06_ANTICIPO_CONTRATO'; END IF;
 EXECUTE replace(resumen,a,$x$IF p_datos->>'accion'='anticipo_proveedor' THEN
   RETURN mcp_privado.anticipo_resumen(p_org,p_datos);
 END IF;
 $x$||a);
 EXECUTE replace(reservar,b,$x$(es_fx OR p_datos->>'accion'='anticipo_proveedor'
     OR s.datos->>'accion' IN ('traspaso_historico','anticipo_proveedor'))$x$);
 erp:=replace(erp,c,$x$x.datos->>'accion' IN ('pago_historico','traspaso_historico','anticipo_proveedor')$x$);
 EXECUTE replace(erp,d,$x$s.datos->>'accion' IN ('reasignar','pago_historico','factura_proveedor','traspaso_historico','anticipo_proveedor')$x$);
 decidir:=replace(decidir,f,$x$s.datos->>'accion' NOT IN ('reasignar','pago_historico','factura_proveedor','anticipo_proveedor')$x$);
 decidir:=replace(decidir,g,$x$CASE WHEN s.datos->>'accion' IN ('pago_historico','anticipo_proveedor')$x$);
 EXECUTE replace(decidir,h,$x$IF tipo='anticipo_proveedor' THEN
       salida:=mcp_privado.anticipo_aplicar(s);
     ELSIF tipo='reasignar' THEN$x$);
 srv:=replace(srv,l,$x$IF p_datos->>'accion'='anticipo_proveedor' AND mcp_privado.activa(a) IS NOT TRUE THEN
       RAISE EXCEPTION 'MCP_ACCESO' USING ERRCODE='42501';
     END IF;
     $x$||l);
 srv:=replace(srv,j,$x$'acuse',CASE WHEN s.datos->>'accion'='anticipo_proveedor'
     THEN s.acuse-ARRAY['autor','responsable'] WHEN s.datos->>'accion'='consolidacion_embarques'$x$);
 EXECUTE replace(srv,k,$x$'resumen',CASE WHEN s.datos->>'accion'='anticipo_proveedor'
     THEN (SELECT jsonb_object_agg(key,value) FROM jsonb_each(s.resumen)
       WHERE key IN ('accion','linea','embarque','proveedor','anticipo','importe','moneda','fecha','numeroPartidas','version'))
     WHEN s.datos->>'accion'='consolidacion_embarques'$x$);
END $mcp_anticipo$;
