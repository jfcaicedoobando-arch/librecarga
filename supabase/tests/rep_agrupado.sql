-- Cartera anterior simulada. Sin PAC, red, ventas ni cobros de producción.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 org_ uuid:=gen_random_uuid(); usuario uuid:=gen_random_uuid(); cliente_ uuid:=gen_random_uuid();
 cuenta_ uuid:=gen_random_uuid(); mov uuid:=gen_random_uuid(); otro uuid:=gen_random_uuid();
 baja uuid:=gen_random_uuid(); nativa uuid:=gen_random_uuid(); ingreso1 uuid:=gen_random_uuid();
 ingreso2 uuid:=gen_random_uuid(); nota uuid:=gen_random_uuid(); pago uuid:=gen_random_uuid();
 linea uuid:=gen_random_uuid(); estado_ uuid:=gen_random_uuid(); solicitud uuid:=gen_random_uuid();
 acceso_ uuid; lectura uuid; renovado uuid; oauth uuid; huella_ text; huella_oauth text;
 dia date:=public.fecha_negocio_mx()-3; emitida date:=dia-10; x record; archivo text;
 xmls jsonb:='[]'; detalle text:=''; timbre text; vista jsonb; datos jsonb; respuesta jsonb; final_ jsonb;
 resumen_ jsonb; revision_ text:=encode(sha256(convert_to(mov::text,'UTF8')),'hex');
 antes jsonb; envios bigint; sesion text; partida jsonb; apunte jsonb; banco jsonb;
 otra_org uuid:=gen_random_uuid(); otro_lector uuid:=gen_random_uuid();
BEGIN
 IF has_function_privilege('authenticated','public._rep_agrupado_estado(uuid,uuid,uuid)','EXECUTE')
   OR has_function_privilege('authenticated','public._rep_agrupado_org_lectura()','EXECUTE')
   OR has_function_privilege('authenticated','public._rep_agrupado_admite_extracto(public.bbva_movimientos,public.banco_evidencias)','EXECUTE')
   OR has_function_privilege('anon','public.banco_reps_agrupados(uuid[])','EXECUTE')
   OR has_function_privilege('service_role','public.banco_contar_pendientes_pago()','EXECUTE')
 THEN RAISE EXCEPTION 'Permiso incorrecto del lector del auxiliar'; END IF;
 IF has_function_privilege('authenticated','public.rep_agrupado(uuid,uuid,uuid,uuid,text,jsonb)','EXECUTE')
   OR has_function_privilege('anon','public.rep_agrupado_mcp(text,text)','EXECUTE')
   OR has_function_privilege('authenticated','public.rep_agrupado_mcp(text,text)','EXECUTE')
   OR has_function_privilege('service_role','public.mcp_permiso_rep_agrupado(uuid,uuid,boolean)','EXECUTE')
   OR has_function_privilege('service_role','public._rep_agrupado_acceso(uuid,uuid,uuid)','EXECUTE')
   OR has_column_privilege('authenticated','public.mcp_accesos','rep_agrupado','UPDATE')
   OR has_column_privilege('service_role','public.mcp_accesos','rep_agrupado','UPDATE')
   OR has_table_privilege('authenticated','public.rep_agrupado_documentos','SELECT')
   OR has_table_privilege('service_role','public.rep_agrupados','UPDATE')
   OR has_table_privilege('service_role','public.rep_agrupado_documentos','SELECT')
 THEN RAISE EXCEPTION 'Acceso directo a evidencia o permisos privados'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org_,'Empresa de prueba');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(usuario,usuario||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org_,usuario,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(usuario,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente_,org_,'Prueba','qa@example.test','BBB010101BBB');
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(org_,'empresa','rfc','"AAA010101AAA"')
   ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(org_,'AAA010101AAA',dia-20,'paused',true,false,false,'prueba','simulada');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,moneda,numero_cuenta,fecha_saldo_inicial)
   VALUES(cuenta_,org_,'Laboratorio','MXN','1234567890',dia-20);
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,abono,hash_dedupe,importado_por,referencia,concepto)
   VALUES(mov,org_,cuenta_,dia,63220,'manual-'||gen_random_uuid(),usuario,
     'SPEI RECIBIDOBBASE/ 0000000001 facturas 848 y 957','PAGO FACTURAS 848 & 957 PRUEBA'),
     (otro,org_,cuenta_,dia+1,63220,repeat('c',40),usuario,'QA 2','Importado');
 INSERT INTO public.facturas(id,organization_id,cliente_id,numero,serie,metodo_pago,subtotal,iva,total,fecha_emision,fecha_vencimiento,deleted_at)
   VALUES(baja,org_,cliente_,'848',NULL,'PPD',24500,3920,28420,emitida,dia+30,now()),
         (nativa,org_,cliente_,'957','F','PPD',100,16,116,emitida,dia+30,NULL);
 SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) INTO antes FROM public.facturas f WHERE f.organization_id=org_;
 SELECT count(*) INTO envios FROM public.lp_outbox WHERE org=org_;
 sesion:=jsonb_build_object('sub',usuario,'role','authenticated')::text;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>2 OR EXISTS(SELECT FROM public.banco_reps_agrupados(ARRAY[mov,otro]))
 THEN RAISE EXCEPTION 'El auxiliar sin REP cambió'; END IF;
 BEGIN
   PERFORM public.banco_reps_agrupados(array_fill(mov,ARRAY[501]));
   RAISE EXCEPTION 'Aceptó lote excesivo';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 acceso_:=(public.mcp_erp(org_,'crear','{"preparar":true}')->>'id')::uuid;
 lectura:=(public.mcp_erp(org_,'crear','{"preparar":false}')->>'id')::uuid;
 PERFORM public.mcp_permiso_rep(org_,acceso_,true);
 IF public.mcp_permiso_rep_agrupado(org_) IS DISTINCT FROM '{"accesos":[]}'::jsonb THEN
   RAISE EXCEPTION 'Heredó el permiso de sustitución';
 END IF;
 BEGIN
   PERFORM public.mcp_permiso_rep_agrupado(org_,lectura,true);
   RAISE EXCEPTION 'Una clave sin preparación recibió permiso de emisión';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 SELECT huella INTO STRICT huella_ FROM public.mcp_accesos WHERE id=acceso_;
 IF public.rep_agrupado_mcp(huella_,NULL) IS NOT NULL THEN RAISE EXCEPTION 'Confundió sustitución y emisión'; END IF;
 oauth:=public.mcp_oauth_alta(org_,usuario,'https://qa.example.test',usuario::text,'cliente',true,now()+interval '1 day');
 SELECT huella INTO STRICT huella_oauth FROM public.mcp_accesos WHERE id=oauth;
 SET LOCAL ROLE authenticated;
 PERFORM public.mcp_permiso_rep_agrupado(org_,acceso_,true);
 PERFORM public.mcp_permiso_rep_agrupado(org_,oauth,true);
 renovado:=(public.mcp_erp(org_,'renovar',jsonb_build_object('id',acceso_))->>'id')::uuid;
 RESET ROLE;
 IF (SELECT rep_agrupado FROM public.mcp_accesos WHERE id=renovado) THEN RAISE EXCEPTION 'Renovación heredó el permiso'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 IF public.rep_agrupado_mcp(huella_,NULL) IS DISTINCT FROM jsonb_build_object('org',org_,'actor',usuario,'acceso',acceso_)
   OR public.rep_agrupado_mcp(NULL,oauth::text)->>'acceso' IS DISTINCT FROM oauth::text
   OR public.rep_agrupado_mcp(huella_oauth,NULL) IS NOT NULL OR public.rep_agrupado_mcp(NULL,acceso_::text) IS NOT NULL
   OR public.rep_agrupado_mcp(huella_,oauth::text) IS NOT NULL THEN RAISE EXCEPTION 'Origen ambiguo de la conexión'; END IF;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,renovado,mov,'contexto','{}');
   RAISE EXCEPTION 'Aceptó la conexión renovada';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.rep_agrupado(gen_random_uuid(),usuario,NULL,mov,'contexto','{}');
   RAISE EXCEPTION 'Aceptó otra empresa';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 vista:=public.rep_agrupado(org_,usuario,NULL,mov,'contexto','{}');
 IF vista->>'estado' IS DISTINCT FROM 'disponible' OR vista->>'cuenta' IS DISTINCT FROM cuenta_::text
 THEN RAISE EXCEPTION 'Abono no disponible'; END IF;

 -- El orden de los XML difiere del resumen. La NC corresponde sólo al 957.
 FOR x IN SELECT * FROM (VALUES ('I','957',ingreso2,41000,6560),('I','848',ingreso1,24500,3920),
   ('E','13',nota,11000,1760)) a(tipo,folio,clave,base,iva) LOOP
   archivo:=format($xml$<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="%s"
      Folio="%s" SubTotal="%s" Total="%s" MetodoPago="%s" FormaPago="99" Moneda="MXN" Sello="prueba" Fecha="%sT12:00:00">
     %s<c:Emisor Rfc="AAA010101AAA"/><c:Receptor Rfc="BBB010101BBB" UsoCFDI="%s"/>
     <c:Conceptos><c:Concepto ObjetoImp="02" Importe="%s" Descripcion="Flete"/></c:Conceptos>
     <c:Impuestos TotalImpuestosTrasladados="%s"><c:Traslados>
       <c:Traslado Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Base="%s" Importe="%s"/>
     </c:Traslados></c:Impuestos>
     <c:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1"
       UUID="%s" SelloSAT="demo" SelloCFD="prueba" FechaTimbrado="%sT12:00:01"/></c:Complemento></c:Comprobante>$xml$,
      x.tipo,x.folio,x.base,x.base+x.iva,CASE WHEN x.tipo='I' THEN 'PPD' ELSE 'PUE' END,emitida,
      CASE WHEN x.tipo='I' THEN '' ELSE format('<c:CfdiRelacionados TipoRelacion="01"><c:CfdiRelacionado UUID="%s"/></c:CfdiRelacionados>',ingreso2) END,
      CASE WHEN x.tipo='I' THEN 'G03' ELSE 'G02' END,x.base,x.iva,x.base,x.iva,x.clave,emitida);
   xmls:=xmls||jsonb_build_array(archivo);
 END LOOP;
 resumen_:=jsonb_build_object('movimiento',mov,'fecha',dia,'importe',63220,'moneda','MXN','emisor','AAA010101AAA',
   'receptor','BBB010101BBB','cliente',cliente_,'facturas',jsonb_build_array(
     jsonb_build_object('uuid',ingreso1,'folio','848','fecha',emitida,'original',28420,'credito',0,'aplicado',28420,'base',24500,'iva',3920,'saldo',0),
     jsonb_build_object('uuid',ingreso2,'folio','957','fecha',emitida,'original',47560,'credito',12760,'aplicado',34800,'base',30000,'iva',4800,'saldo',0)),
   'notas',jsonb_build_array(jsonb_build_object('uuid',nota,'factura',ingreso2,'importe',12760,'fecha',emitida)));
 datos:=jsonb_build_object('version',vista->>'version','xmls',xmls,'resumen',resumen_);
 PERFORM public.rep_agrupado(org_,usuario,acceso_,mov,'validar',datos);
 RESET ROLE;
 IF EXISTS(SELECT FROM public.rep_agrupados WHERE movimiento=mov) THEN RAISE EXCEPTION 'Vista guardó reserva'; END IF;
 BEGIN
   UPDATE public.organization_members SET role='tesorero' WHERE organization_id=org_ AND user_id=usuario;
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',datos);
   RAISE EXCEPTION 'Aceptó un rol sin permiso fiscal';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'REP_AGRUPADO_ACCESO' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,modulo,accion,entidad_id)
    VALUES(org_,usuario,'tesoreria','desvincular_movimiento_cobro_rep_cancelado',mov);
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',datos);
   RAISE EXCEPTION 'Aceptó un abono que tenía un cobro anterior';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_MOVIMIENTO' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.cxc_cfdi_externo(organization_id,factura_id,uuid_cfdi,tipo,contenido,huella,resumen,fuente,autor)
   VALUES(org_,nativa,gen_random_uuid(),'P',format('<DoctoRelacionado IdDocumento="%s"/>',upper(ingreso1::text)),
     'prueba','{}','QA',usuario);
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',datos);
   RAISE EXCEPTION 'Ignoró un REP que ya relacionaba el UUID';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_DUPLICADO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.facturas SET deleted_at=NULL WHERE id=baja;
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',datos);
   RAISE EXCEPTION 'Aceptó una factura activa';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_ANTECEDENTE' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,abono,hash_dedupe,importado_por)
     VALUES(org_,cuenta_,dia,63220,repeat('d',40),usuario);
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',datos);
   RAISE EXCEPTION 'Aceptó un depósito ambiguo';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_MOVIMIENTO' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',jsonb_set(datos,'{resumen,facturas,0,aplicado}','100'));
   RAISE EXCEPTION 'Aceptó un resumen alterado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_RESUMEN' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'validar',jsonb_set(datos,'{xmls,2}',to_jsonb(replace(xmls->>2,'BBB010101BBB','CCC010101CCC'))));
   RAISE EXCEPTION 'Aceptó NC de otro cliente';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_XML' THEN RAISE; END IF; END;
 datos:=datos||jsonb_build_object('revision',revision_);
 SET LOCAL ROLE service_role;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,acceso_,mov,'reservar',jsonb_set(datos,'{version}','"anterior"'));
   RAISE EXCEPTION 'Aceptó la versión obsoleta';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_REVISION' THEN RAISE; END IF; END;
 respuesta:=public.rep_agrupado(org_,usuario,acceso_,mov,'reservar',datos);
 IF respuesta->>'estado' IS DISTINCT FROM 'reservado' OR respuesta->>'nuevo' IS DISTINCT FROM 'true'
   OR respuesta ? 'xmls' OR respuesta->'resumen' IS DISTINCT FROM resumen_
   OR public.rep_agrupado(org_,usuario,acceso_,mov,'reservar',datos)->>'nuevo' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'Reserva no idempotente'; END IF;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,oauth,mov,'reservar',datos);
   RAISE EXCEPTION 'Otra conexión pudo reservar';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 IF (SELECT sum(saldo) FROM public.rep_agrupado_documentos WHERE movimiento=mov) IS DISTINCT FROM 63220
 THEN RAISE EXCEPTION 'Liquidó sin timbre'; END IF;
 SELECT public._ag09_apunte(m,0) INTO STRICT apunte FROM public.bbva_movimientos m WHERE m.id=mov;
 IF apunte#>>'{repAgrupado,estado}' IS DISTINCT FROM 'reservado' OR apunte->>'elegible' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'Ofreció reutilizar la reserva'; END IF;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>2 OR NOT EXISTS(
   SELECT FROM public.banco_reps_agrupados(ARRAY[mov,otro]) WHERE movimiento=mov AND folio IS NULL)
 THEN RAISE EXCEPTION 'Una reserva no acredita el pago'; END IF;
 RESET ROLE;
 BEGIN
   UPDATE public.bbva_movimientos SET estado_conciliacion='Ignorado' WHERE id=mov;
   RAISE EXCEPTION 'Permitió ignorar el depósito';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_MOVIMIENTO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.facturas SET deleted_at=NULL WHERE id=baja;
   RAISE EXCEPTION 'Reactivó la ficha archivada';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_DUPLICADO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.cuentas_bancarias SET activa=false WHERE id=cuenta_;
   RAISE EXCEPTION 'Desactivó la cuenta en una emisión sin resolver';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_MOVIMIENTO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.clientes SET rfc='CCC010101CCC' WHERE id=cliente_;
   RAISE EXCEPTION 'Cambió el receptor antes de guardar el timbre';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_CLIENTE' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.cxc_cfdi_externo(organization_id,factura_id,uuid_cfdi,tipo,contenido,huella,resumen,fuente,autor)
   VALUES(org_,nativa,gen_random_uuid(),'P',format('<DoctoRelacionado IdDocumento="%s"/>',upper(ingreso2::text)),
     'prueba','{}','QA',usuario);
   RAISE EXCEPTION 'Aceptó un segundo vínculo en el expediente fiscal anterior';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_DUPLICADO' THEN RAISE; END IF; END;
 BEGIN
   vista:=public.rep_agrupado(org_,usuario,NULL,otro,'contexto','{}');
   PERFORM public.rep_agrupado(org_,usuario,NULL,otro,'validar',datos||jsonb_build_object('version',vista->>'version'));
   RAISE EXCEPTION 'Reutilizó CFDI reservado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_DUPLICADO' THEN RAISE; END IF; END;
 -- Revocar el canal no pierde el expediente. El mismo actor puede recuperar
 -- en la web el intento que ya se había iniciado.
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.mcp_permiso_rep_agrupado(org_,acceso_,false);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,acceso_,mov,'contexto','{}');
   RAISE EXCEPTION 'Consultó tras revocar';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 final_:=jsonb_build_object('revision',revision_,'proveedor','qa-'||mov);
 respuesta:=public.rep_agrupado(org_,usuario,NULL,mov,'registrar',final_);
 IF respuesta->>'estado' IS DISTINCT FROM 'emitido' THEN RAISE EXCEPTION 'No conservó la identidad del PAC'; END IF;
 RESET ROLE;
 SELECT public._ag09_apunte(m,0) INTO STRICT apunte FROM public.bbva_movimientos m WHERE m.id=mov;
 IF apunte->'repAgrupado' IS DISTINCT FROM '{"estado":"emitido","folio":null}'::jsonb
   OR apunte->>'elegible' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'El resultado del PAC todavía requiere verificación'; END IF;
 SET LOCAL ROLE service_role;
 FOR x IN SELECT * FROM jsonb_to_recordset(resumen_->'facturas') d(uuid uuid,aplicado numeric,base numeric,iva numeric) LOOP
   detalle:=detalle||format($xml$<p:DoctoRelacionado IdDocumento="%s" MonedaDR="MXN" NumParcialidad="1"
    ImpSaldoAnt="%s" ImpPagado="%s" ImpSaldoInsoluto="0" ObjetoImpDR="02">
     <p:ImpuestosDR><p:TrasladosDR><p:TrasladoDR ImpuestoDR="002" TipoFactorDR="Tasa" TasaOCuotaDR="0.160000"
      BaseDR="%s" ImporteDR="%s"/></p:TrasladosDR></p:ImpuestosDR></p:DoctoRelacionado>$xml$,
     x.uuid,x.aplicado,x.aplicado,x.base,x.iva);
 END LOOP;
 timbre:=format($xml$<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="P"
    Serie="P" Folio="241" Total="0" Moneda="XXX" Sello="demo"><c:Emisor Rfc="AAA010101AAA"/>
    <c:Receptor Rfc="BBB010101BBB" UsoCFDI="CP01"/><c:Complemento>
    <p:Pagos xmlns:p="http://www.sat.gob.mx/Pagos20" Version="2.0"><p:Totales MontoTotalPagos="63220"
      TotalTrasladosBaseIVA16="54500" TotalTrasladosImpuestoIVA16="8720"/>
    <p:Pago FechaPago="%sT12:00:00" FormaDePagoP="03" MonedaP="MXN" Monto="63220">%s
    <p:ImpuestosP><p:TrasladosP><p:TrasladoP BaseP="54500" ImporteP="8720" ImpuestoP="002" TipoFactorP="Tasa" TasaOCuotaP="0.160000"/>
    </p:TrasladosP></p:ImpuestosP></p:Pago></p:Pagos>
    <t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1"
     UUID="%s" SelloSAT="ejemplo" SelloCFD="demo" FechaTimbrado="%sT12:00:01"/></c:Complemento></c:Comprobante>$xml$,
     dia,detalle,pago,dia+1);
 final_:=final_||jsonb_build_object('rep',pago,'folio','P241','xml',timbre,'verificado',clock_timestamp());
 BEGIN
   PERFORM public.rep_agrupado(org_,usuario,NULL,mov,'finalizar',jsonb_set(final_,'{xml}',to_jsonb(replace(timbre,ingreso1::text,ingreso2::text))));
   RAISE EXCEPTION 'Liquidó dos veces la misma factura';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'REP_AGRUPADO_TIMBRE' THEN RAISE; END IF; END;
 respuesta:=public.rep_agrupado(org_,usuario,NULL,mov,'finalizar',final_);
 IF respuesta->>'estado' IS DISTINCT FROM 'aplicado' OR respuesta->>'rep' IS DISTINCT FROM pago::text
   OR respuesta ? 'xml' OR public.rep_agrupado(org_,usuario,NULL,mov,'finalizar',final_) IS DISTINCT FROM respuesta
 THEN RAISE EXCEPTION 'Aplicación no idempotente'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.rep_agrupado_documentos WHERE movimiento=mov)<>4
   OR (SELECT sum(saldo) FROM public.rep_agrupado_documentos WHERE movimiento=mov) IS DISTINCT FROM 0
   OR (SELECT sum(aplicado) FROM public.rep_agrupado_documentos WHERE movimiento=mov)<>63220
   OR NOT EXISTS(SELECT FROM public.rep_agrupado_documentos WHERE uuid_cfdi=ingreso2 AND credito=12760 AND aplicado=34800)
   OR NOT EXISTS(SELECT FROM public.rep_agrupado_documentos WHERE uuid_cfdi=nota AND relacionado=ingreso2 AND contenido=xmls->>2)
   OR NOT EXISTS(SELECT FROM public.rep_agrupado_documentos WHERE uuid_cfdi=pago AND contenido=timbre)
   OR (SELECT jsonb_agg(to_jsonb(f) ORDER BY f.id) FROM public.facturas f WHERE f.organization_id=org_) IS DISTINCT FROM antes
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=org_)<>2
   OR (SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=mov AND accion LIKE 'rep_agrupado_%')<>3
   OR EXISTS(SELECT FROM public.pagos_factura WHERE organization_id=org_)
   OR EXISTS(SELECT FROM public.pagos_factura_lote WHERE organization_id=org_)
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE movimiento_id=mov)
   OR (SELECT count(*) FROM public.lp_outbox WHERE org=org_)<>envios
 THEN RAISE EXCEPTION 'Diferencias en saldos, efectos secundarios o pérdida del soporte'; END IF;
 -- Quimcelt simulado. Conservar el segundo abono del mismo importe como pendiente.
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>1 OR
   (SELECT jsonb_agg(to_jsonb(r)) FROM public.banco_reps_agrupados(ARRAY[otro,mov,mov]) r)
     IS DISTINCT FROM jsonb_build_array(jsonb_build_object('movimiento',mov,'folio','P241'))
 THEN RAISE EXCEPTION 'La web no separó el REP aplicado del otro abono'; END IF;
 RESET ROLE;
 INSERT INTO public.organizations(id,nombre) VALUES(otra_org,'Otra organización');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(otro_lector,otro_lector||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(otra_org,otro_lector,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(otro_lector,'contador') ON CONFLICT DO NOTHING;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',otro_lector,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>0 OR EXISTS(SELECT FROM public.banco_reps_agrupados(ARRAY[mov]))
 THEN RAISE EXCEPTION 'Se leyó el auxiliar ajeno'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',sesion,true);
 -- La conciliación bancaria es independiente de la aplicación fiscal.
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta_,'qa-agrupado','ABC','qa.pdf',usuario);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(estado_,org_,cuenta_,'qa-agrupado','MXN',dia-1,dia+1,'prueba','AAA010101AAA',sha256(convert_to('prueba','UTF8')),1,1);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(linea,org_,cuenta_,'MXN',dia,'QA','Abono de prueba',63220,'qa.pdf','qa-1',1,usuario,'qa-agrupado');
 BEGIN
   INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
     VALUES(linea,mov,63220,'Cotejo de prueba',usuario,solicitud);
   RAISE EXCEPTION 'Aceptó una línea sin verificar';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'REP_AGRUPADO_EXTRACTO' THEN RAISE; END IF; END;
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(estado_,1,'manual','verified',jsonb_build_object('lines',jsonb_build_array(jsonb_build_object(
     'id',linea,'date',dia,'amount',63220))),usuario,now());
 SELECT public._ag09_apunte(m,0) INTO STRICT apunte FROM public.bbva_movimientos m WHERE m.id=mov;
 IF apunte->'repAgrupado' IS DISTINCT FROM '{"estado":"aplicado","folio":"P241"}'::jsonb
   OR apunte->>'estadoConciliacion' IS DISTINCT FROM 'Conciliado' OR apunte->>'elegible' IS DISTINCT FROM 'true'
   OR apunte->>'cobros' IS DISTINCT FROM '0'
 THEN RAISE EXCEPTION 'Confundió el cobro externo con la aplicación al extracto'; END IF;
 SELECT jsonb_build_object('linea',linea,'movimiento',m.id,'importe',m.abono,'motivo','Cotejo de prueba',
     'version',m.xmin::text,'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,0))
   INTO partida FROM public.bbva_movimientos m JOIN public.banco_evidencias e ON e.id=linea WHERE m.id=mov;
 IF public._ag09_partidas(org_,cuenta_,jsonb_build_array(partida))#>>'{0,elegible}' IS DISTINCT FROM 'true'
   OR public._ag09_partidas(org_,cuenta_,jsonb_build_array(partida||'{"importe":100}'::jsonb))#>>'{0,elegible}' IS DISTINCT FROM 'false'
 THEN RAISE EXCEPTION 'El REP requiere el vínculo completo al PDF'; END IF;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.banco_operar(cuenta_,'confirmar',jsonb_build_object('solicitud',solicitud,'modo','remesa',
   'partidas',jsonb_build_array(partida)));
 RESET ROLE;
 IF (SELECT count(*) FROM public.banco_aplicaciones WHERE movimiento_id=mov AND evidencia_id=linea)<>1
 THEN RAISE EXCEPTION 'No permitió la conciliación normal posterior'; END IF;
 IF public.rep_agrupado(org_,usuario,NULL,mov,'contexto','{}') IS DISTINCT FROM respuesta
 THEN RAISE EXCEPTION 'No recuperó el comprobante después de conciliar'; END IF;
 banco:=public._mcp_consulta(org_,jsonb_build_object('cuenta',cuenta_,'inicio',dia,'fin',dia));
 IF banco#>>'{filas,0,estado}' IS DISTINCT FROM 'completo'
   OR (banco#>>'{filas,0,pendiente}')::numeric IS DISTINCT FROM 0
   OR banco#>'{filas,0,vigentes}' IS DISTINCT FROM jsonb_build_array(mov)
   OR banco#>'{filas,0,repAgrupado}' IS DISTINCT FROM apunte->'repAgrupado'
   OR (SELECT public._mcp_linea_pagina(e,0,0,NULL)#>'{historial,0,repAgrupado}' FROM public.banco_evidencias e
      WHERE e.id=linea) IS DISTINCT FROM apunte->'repAgrupado'
   OR (SELECT public._rep_agrupado_admite_extracto(m,e) FROM public.bbva_movimientos m
       JOIN public.banco_evidencias e ON e.id=linea WHERE m.id=mov)
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=org_)<>2
   OR EXISTS(SELECT FROM public.pagos_factura WHERE organization_id=org_)
   OR (SELECT count(*) FROM public.lp_outbox WHERE org=org_)<>envios
 THEN RAISE EXCEPTION 'Diferencia entre web, MCP y el vínculo único del extracto'; END IF;
END $test$;
ROLLBACK;
