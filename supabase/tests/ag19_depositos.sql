BEGIN;
-- Recorrido sintético de tres originales, un abono y un aviso. Todo se revierte.
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 v_empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 fac uuid; doc uuid; timbre uuid; ajuste uuid; n int; monto numeric; iva numeric; migrado numeric;
 xml_entrada text; hoy date:=DATE '2026-06-21'; dia date:=DATE '2026-08-04';
 cuenta uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado_pdf uuid:=gen_random_uuid();
 docs uuid[]:='{}'; archivos jsonb:='{}'; pedido jsonb; vista jsonb; confirmacion jsonb; respuesta jsonb; reintento jsonb;
 antes jsonb; despues jsonb; saldo numeric; envios bigint; prueba jsonb; sesion text; acceso text; lector text; resumen_mcp jsonb; datos_mcp jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(v_empresa,'Elogistix');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'ag19-contador@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(v_empresa,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente,v_empresa,'Cliente QA','ag19@example.test','BBB010101BBB');
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(v_empresa,'empresa','rfc','"AAA010101AAA"')
   ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(v_empresa,'AAA010101AAA',hoy-20,'paused',true,false,false,'prueba','clave-sintetica');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,numero_cuenta,saldo_inicial,fecha_saldo_inicial,activa)
   VALUES(cuenta,v_empresa,'QA agosto','BBVA','USD','0000005614',3767.14,DATE '2026-08-01',true);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta,'qa-ag19','ABC','prueba.pdf',actor);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(estado_pdf,v_empresa,cuenta,'qa-ag19','USD',DATE '2026-08-01',DATE '2026-08-31','prueba','AAA010101AAA',
      sha256(convert_to('clave-sintetica','UTF8')),3,3);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(linea,v_empresa,cuenta,'USD',dia,'QA-937-939-940','Abono sintético',37890,'prueba.pdf','mov-qa',1,actor,'qa-ag19');
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(estado_pdf,3,'manual','verified',jsonb_build_object('opening',3767.14,'closing',41657.14,'credits',37890,
     'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
     'id',linea,'date',dia,'amount',37890))),actor,now());
 sesion:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 PERFORM set_config('request.jwt.claims',sesion,true);
 FOR n,monto,iva,migrado IN VALUES (937,5450,20,5450),(939,26000,100,NULL::numeric),(940,6300,20,6320) LOOP
   doc:=gen_random_uuid(); timbre:=gen_random_uuid(); fac:=NULL; ajuste:=NULL;
   xml_entrada:=format($xml$<c:Comprobante xmlns:c="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="I" Fecha="%sT12:00:00"
      Folio="%s" SubTotal="%s" Total="%s" MetodoPago="PPD" TipoCambio="18.15" Moneda="USD" Sello="demo" FormaPago="99">
    <c:Emisor Rfc="AAA010101AAA"/><c:Receptor Rfc="BBB010101BBB" UsoCFDI="G03"/>
    <c:Conceptos><c:Concepto ObjetoImp="02" Importe="%s" Descripcion="Prueba">
      <c:Impuestos><c:Traslados><c:Traslado Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="%s"/></c:Traslados></c:Impuestos>
    </c:Concepto><c:Concepto ObjetoImp="01" Importe="%s" Descripcion="Flete de laboratorio"/></c:Conceptos>
    <c:Impuestos TotalImpuestosTrasladados="%s"><c:Traslados><c:Traslado Impuesto="002" Importe="%s"/></c:Traslados></c:Impuestos>
    <c:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital"
     Version="1.1" UUID="%s" SelloSAT="ejemplo" SelloCFD="demo" FechaTimbrado="%sT12:00:01"/></c:Complemento>
    </c:Comprobante>$xml$,hoy-2,n,monto,monto+iva,round(iva/0.16,2),iva,monto-round(iva/0.16,2),iva,iva,timbre,hoy-2);
   INSERT INTO public.cliente_documentos(id,organization_id,cliente_id,tipo,nombre,archivo,tamano_bytes)
    VALUES(doc,v_empresa,cliente,'Otro',n||'.xml','clientes/'||cliente||'/'||n||'.xml',octet_length(xml_entrada));
   IF migrado IS NOT NULL THEN
     fac:=gen_random_uuid(); ajuste:=gen_random_uuid();
     ALTER TABLE public.facturas DISABLE TRIGGER trg_factura_tc_dof_obligatorio;
     INSERT INTO public.facturas(id,organization_id,cliente_id,metodo_pago,numero,subtotal,total,moneda,tipo_cambio,fecha_emision,fecha_vencimiento,estado)
      VALUES(fac,v_empresa,cliente,'PPD',n::text,migrado,migrado,'USD',1,hoy-2,hoy+10,'Borrador');
     ALTER TABLE public.facturas ENABLE TRIGGER trg_factura_tc_dof_obligatorio;
     INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,tasa_iva_aplicada)
      VALUES(fac,v_empresa,'Prueba de saldo',1,migrado,migrado,'USD','no_objeto',null);
     UPDATE public.facturas SET estado='Emitida' WHERE id=fac;
     ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
     INSERT INTO public.pagos_factura(id,factura_id,organization_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,estado_rep,referencia)
      VALUES(ajuste,fac,v_empresa,hoy-2,migrado,'USD',18.15,migrado,'03','NoAplica','AJUSTE-LEGACY');
     ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
   END IF;
   docs:=array_append(docs,doc);
   archivos:=archivos||jsonb_build_object(doc,xml_entrada);
 END LOOP;
 SELECT jsonb_agg(jsonb_build_array(to_jsonb(f),to_jsonb(p)) ORDER BY f.id) INTO antes
   FROM public.facturas f LEFT JOIN public.pagos_factura p ON p.factura_id=f.id WHERE f.organization_id=v_empresa;
 SELECT count(*) INTO envios FROM public.lp_outbox l WHERE l.org=v_empresa;
 saldo:=public.saldo_cuenta_bancaria(cuenta);
 pedido:=jsonb_build_object('clave',gen_random_uuid(),'cuenta',cuenta,'linea',linea,'statementId',estado_pdf,'version',3,
   'cliente',cliente,'documentos',docs,'tipoCambio',18.15,'motivo','Aviso del cliente de laboratorio para los tres folios');
 SET LOCAL ROLE authenticated;
 SELECT encode(sha256(convert_to(public.mcp_erp(v_empresa,'crear','{"preparar":true}')->>'token','UTF8')),'hex') INTO acceso;
 SELECT encode(sha256(convert_to(public.mcp_erp(v_empresa,'crear','{"preparar":false}')->>'token','UTF8')),'hex') INTO lector;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 vista:=public.ag19_preparar_web(v_empresa,actor,pedido,archivos);
 IF vista->>'bloqueo' IS NOT NULL OR vista->>'modo' IS DISTINCT FROM 'historico'
   OR jsonb_array_length(vista->'facturas') IS DISTINCT FROM 3 OR (vista->>'efecto')::numeric IS DISTINCT FROM 37890
   OR coalesce(vista::text LIKE '%<c:Comprobante%',true) THEN RAISE EXCEPTION 'Vista no válida %',vista; END IF;
 IF public.ag19_preparar_web(v_empresa,actor,pedido,archivos)->>'id' IS DISTINCT FROM vista->>'id'
 THEN RAISE EXCEPTION 'No recuperó la propuesta'; END IF;
 -- Contrato MCP. Los originales los carga la función Edge fuera del modelo.
 datos_mcp:=jsonb_build_object('pedido',pedido||jsonb_build_object('clave',gen_random_uuid()),'originales',archivos);
 BEGIN
   PERFORM public.mcp_servicio(lector,'ag19_preparar',datos_mcp);
   RAISE EXCEPTION 'Preparó una solicitud sin permiso de preparación';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 resumen_mcp:=public.mcp_servicio(acceso,'ag19_preparar',datos_mcp);
 IF resumen_mcp->>'id' IS NULL OR resumen_mcp->'facturas' IS DISTINCT FROM vista->'facturas'
   OR resumen_mcp ?| ARRAY['nombreCliente','referencia','motivo','originales']
   OR resumen_mcp::text LIKE '%<c:%' OR resumen_mcp::text LIKE '%/clientes/%'
   OR public.mcp_servicio(acceso,'ag19_preparar',datos_mcp) IS DISTINCT FROM resumen_mcp
 THEN RAISE EXCEPTION 'Diferencia en la vista MCP'; END IF;
 vista:=resumen_mcp;
 SET LOCAL ROLE postgres;
 IF EXISTS(SELECT FROM public.ag19_facturas WHERE organization_id=v_empresa)
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=linea)
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo THEN RAISE EXCEPTION 'La vista alteró los libros'; END IF;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 confirmacion:=jsonb_build_object('id',vista->>'id','revision',vista->>'revision','ordenante',true,'fiscal',true,
   'archivo',encode(convert_to('%PDF-1.7 texto sintetico del aviso comercial de QA de agosto 2026 %%EOF','UTF8'),'base64'));
 FOR prueba IN VALUES (confirmacion-'archivo'),(confirmacion||'{"fiscal":false}'::jsonb),
    (confirmacion||'{"ordenante":false}'::jsonb),(confirmacion||'{"archivo":"QUJD"}'::jsonb),
    (confirmacion||'{"revision":"anterior"}'::jsonb) LOOP
   BEGIN
     PERFORM public.ag19_erp('confirmar',prueba);
     RAISE EXCEPTION 'Aceptó un aviso o una revisión incorrecta';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM IS DISTINCT FROM (CASE WHEN prueba->>'revision'='anterior' THEN 'AG19_PERMISO' ELSE 'AG19_AVISO' END) THEN RAISE; END IF; END;
 END LOOP;
 SET LOCAL ROLE postgres;
 BEGIN
   INSERT INTO public.cxc_cfdi_externo(id,organization_id,factura_id,uuid_cfdi,tipo,contenido,huella,resumen,fuente,autor)
    VALUES(doc,v_empresa,fac,timbre,'I',xml_entrada,encode(sha256(convert_to(xml_entrada,'UTF8')),'hex'),'{}','qa',actor);
   INSERT INTO public.cxc_cotejo_externo(organization_id,documento,revision,desde,corte,completo,pendientes,soporte,autor)
    VALUES(v_empresa,doc,'qa',hoy-2,hoy,true,true,'Documentos pendientes de cotejo',actor);
   SET LOCAL ROLE authenticated;
   PERFORM public.ag19_erp('confirmar',confirmacion);
   RAISE EXCEPTION 'Aceptó un cotejo con pendientes';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG19_CAMBIO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.cliente_documentos SET archivo='clientes/'||cliente||'/otro.xml' WHERE id=docs[1];
   SET LOCAL ROLE authenticated;
   PERFORM public.ag19_erp('confirmar',confirmacion);
   RAISE EXCEPTION 'Aceptó un cambio del expediente';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG19_CAMBIO' THEN RAISE; END IF; END;
 SET LOCAL ROLE authenticated;
 respuesta:=public.ag19_erp('confirmar',confirmacion);
 reintento:=public.ag19_erp('confirmar',confirmacion);
 IF respuesta->'acuse' IS DISTINCT FROM reintento->'acuse' OR respuesta#>>'{acuse,movimiento}' IS NULL
   OR respuesta#>>'{acuse,aplicacion}' IS NULL OR jsonb_array_length(respuesta#>'{acuse,fichas}') IS DISTINCT FROM 3
 THEN RAISE EXCEPTION 'Acuse repetido o incompleto %',respuesta->'acuse'; END IF;
 IF jsonb_array_length(public.ag19_consultar_facturas(cliente)) IS DISTINCT FROM 3
 THEN RAISE EXCEPTION 'No se publicaron las fichas autorizadas'; END IF;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 IF public.mcp_servicio(acceso,'ag19_estado',jsonb_build_object('id',vista->>'id'))->'acuse' IS DISTINCT FROM respuesta->'acuse'
 THEN RAISE EXCEPTION 'Acuse MCP distinto del navegador'; END IF;
 resumen_mcp:=public.mcp_servicio(lector,'ag19_expediente',jsonb_build_object('cliente',cliente));
 IF jsonb_array_length(resumen_mcp->'facturas') IS DISTINCT FROM 3 OR jsonb_array_length(resumen_mcp->'documentos') IS DISTINCT FROM 3
   OR resumen_mcp::text LIKE '%<c:%' OR resumen_mcp::text LIKE '%clientes/%' OR resumen_mcp::text LIKE '%.xml%'
 THEN RAISE EXCEPTION 'Lectura MCP incompleta o reveló las fuentes privadas'; END IF;
 SET LOCAL ROLE postgres;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SELECT jsonb_agg(jsonb_build_array(to_jsonb(f),to_jsonb(p)) ORDER BY f.id) INTO despues
   FROM public.facturas f LEFT JOIN public.pagos_factura p ON p.factura_id=f.id WHERE f.organization_id=v_empresa;
 IF antes IS DISTINCT FROM despues OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo+37890
   OR (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=linea)<>1
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE cuenta_bancaria_id=cuenta AND fecha=dia AND abono=37890)<>1
   OR (SELECT count(*) FROM public.lp_outbox l WHERE l.org=v_empresa AND l.source<>'bank:'||(respuesta#>>'{acuse,movimiento}'))<>envios
   OR EXISTS(SELECT FROM public.lp_outbox l WHERE l.org=v_empresa AND (l.status<>'queued' OR l.attempts<>0 OR l.poliza_id IS NOT NULL))
   OR NOT EXISTS(SELECT FROM public.lp_connections l WHERE l.org=v_empresa AND l.state='paused')
   OR (SELECT sum((resumen->>'total')::numeric) FROM public.ag19_facturas WHERE organization_id=v_empresa)<>37890
 THEN RAISE EXCEPTION 'Saldo, cartera, historial o integración incorrectos'; END IF;
 BEGIN
   SET LOCAL ROLE service_role;
   PERFORM public.ag19_preparar_web(v_empresa,actor,pedido||jsonb_build_object('clave',gen_random_uuid()),archivos);
   RAISE EXCEPTION 'Aceptó otra propuesta después de aplicar';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG19_REVISAR' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
