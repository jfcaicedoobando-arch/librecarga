-- Laboratorio sintético y desechable. No se leen documentos, bancos ni usuarios reales.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.rechazar_ag18(empresa uuid, datos jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.mcp_erp(empresa,'aprobar',datos);
 RAISE EXCEPTION 'Se aceptó una aprobación incompleta';
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM NOT IN ('MCP_REVISAR','MCP_DATOS','MCP_VERSION') THEN RAISE; END IF;
END $$;
CREATE FUNCTION pg_temp.rechazar_propuesta_ag18(llave text,datos jsonb) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.mcp_servicio(llave,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
 RAISE EXCEPTION 'Se aceptó una propuesta sin revisión completa';
EXCEPTION WHEN raise_exception THEN
 IF SQLERRM NOT IN ('MCP_REVISAR','MCP_DATOS','MCP_VERSION') THEN RAISE; END IF;
END $$;
DO $prueba$
<<ensayo>>
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 empresa_b uuid:=gen_random_uuid(); cliente_b uuid:=gen_random_uuid(); ajeno uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid();
 doc uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); venta uuid:=gen_random_uuid();
 emb uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; compras uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()];
 costos uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; sobrante uuid:=gen_random_uuid();
 cot uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; entradas uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()];
 gestor uuid:=gen_random_uuid(); cola jsonb;
 enviada uuid:=gen_random_uuid(); candidato uuid; comercial jsonb; costos_cot jsonb;
 hbl uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; pagos uuid[]; movs uuid[]; i int; modo text;
 dia date:=public.fecha_negocio_mx()-10; monto numeric:=4310; saldo numeric; antes jsonb;
 sesion text:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 huella text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 lectura text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 seleccion jsonb; vista jsonb; pedido jsonb; propuesta jsonb; decision jsonb; respuesta jsonb; consulta jsonb;
BEGIN
 IF has_function_privilege('authenticated','public._ag18_ejecutar(public.mcp_solicitudes)','EXECUTE')
    OR has_function_privilege('service_role','public._ag18_ejecutar(public.mcp_solicitudes)','EXECUTE')
    OR has_function_privilege('anon','public.embarque_consolidacion(uuid,uuid)','EXECUTE')
    OR has_table_privilege('authenticated','public.embarque_consolidaciones','SELECT')
 THEN RAISE EXCEPTION 'Permisos de consolidación incorrectos'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Ensayo consolidación '||empresa);
 INSERT INTO public.organizations(id,nombre) VALUES(empresa_b,'Empresa ajena QA '||empresa_b);
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente_b,empresa_b,'Otro cliente QA','otro@example.test');
 INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,modo,tipo,estado,bl_master,bl_house,contenedor)
 VALUES(ajeno,empresa_b,'ELIMP98103',cliente_b,'Marítimo','Importación','Por liquidar','QA-MASTER18','QA-HOUSE18','DEMO0981034');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'admin_org') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'Cliente QA','qa@example.test');
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto,origen_proveedor)
   VALUES(proveedor,empresa,'Flete QA','GastoOperativo','Otros','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre,tipo_contable)
   VALUES(categoria,empresa,'Flete QA','CostoDirectoEmbarque');
 PERFORM set_config('request.jwt.claims',sesion,true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(gestor,gestor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,gestor,'gerente_operaciones');
 INSERT INTO public.user_roles(user_id,role) VALUES(gestor,'gerente_operaciones') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Banco QA','BBVA','USD',20000,dia-40);
 FOR i IN 1..2 LOOP
   INSERT INTO public.cotizaciones(id,organization_id,cliente_id,folio,modo,tipo,estado,moneda,tipo_cambio_usd,subtotal,conceptos_venta)
     VALUES(cot[i],empresa,cliente,'COTQA-MAR-'||i,'Marítimo','Importación','Aceptada','USD',CASE WHEN i=2 THEN 17 END,4600,
       '[{"descripcion":"Flete marítimo","cantidad":1,"precio_unitario":4600,"moneda":"USD","total":4600}]');
   INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,modo,tipo,estado,bl_master,bl_house,contenedor,tipo_cambio_usd,cotizacion_id)
     VALUES(emb[i],empresa,'ELIMP9810'||i,cliente,'Marítimo','Importación','Por liquidar','QA-MASTER18','QA-HOUSE18'||repeat(' ',i-1),'DEMO0981034',17,cot[i]);
   INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
     VALUES(hbl[i],empresa,emb[i],'Bill of Lading (BL House)','Recibido',empresa||'/'||emb[i]||'/house-'||i||'.pdf'),
           (gen_random_uuid(),empresa,emb[i],'Bill of Lading (BL Master)','Recibido',empresa||'/'||emb[i]||'/master-qa.pdf');
   INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda)
     VALUES(costos[i],empresa,emb[i],proveedor,'Flete',CASE WHEN i=1 THEN monto-165 ELSE monto END,'USD');
   IF i=1 THEN
     INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda)
       VALUES(sobrante,empresa,emb[i],proveedor,'Maniobras',95,'USD');
     INSERT INTO public.conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,tasa_iva_aplicada)
       VALUES(empresa,emb[i],'Flete de venta',1,4600,4600,'USD','tasa_0',0);
   END IF;
   -- Dos altas anteriores a la comprobación de folio único. Sólo se reproduce la
   -- situación heredada en la preparación desechable, con índices vigentes.
   IF i=2 THEN
     ALTER TABLE public.proveedor_facturas DISABLE TRIGGER trg_proveedor_facturas_dedupe_folio;
     ALTER TABLE public.proveedor_facturas DISABLE TRIGGER trg_proveedor_facturas_folio_unico;
   END IF;
   INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,folio_proveedor,
      categoria_presupuesto_id,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,
      fecha_emision,embarque_id,archivo_pdf_url)
     VALUES(compras[i],empresa,proveedor,'Flete QA','QA-HOUSE18',categoria,'USD',17+i/10.0,monto,0,monto,
       'Vigente','pendiente',dia-4+i,emb[i],'nota-'||i||'.pdf');
   IF i=2 THEN
     ALTER TABLE public.proveedor_facturas ENABLE TRIGGER trg_proveedor_facturas_dedupe_folio;
     ALTER TABLE public.proveedor_facturas ENABLE TRIGGER trg_proveedor_facturas_folio_unico;
   END IF;
   INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto,cantidad,descripcion)
     VALUES(empresa,compras[i],costos[i],CASE WHEN i=1 THEN monto-165 ELSE monto END,1,'Flete');
   IF i=1 THEN
     INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto,cantidad,descripcion)
       VALUES(empresa,compras[i],NULL,monto-165,1,'Flete marítimo'),
             (empresa,compras[i],NULL,50,1,'Participación'),
             (empresa,compras[i],NULL,10,1,'Seguridad portuaria'),
             (empresa,compras[i],NULL,30,1,'Manifiesto'),
             (empresa,compras[i],NULL,75,1,'Liberación');
   END IF;
   INSERT INTO public.embarque_facturas_entrantes(id,organization_id,embarque_id,proveedor_id,proveedor_factura_id,
       archivo_path,archivo_hash,nombre_archivo,estado,capturado_por)
     VALUES(entradas[i],empresa,emb[i],proveedor,compras[i],'nota-'||i||'.pdf',entradas[i]::text,'nota-'||i||'.pdf','capturada',actor);
   INSERT INTO public.embarque_facturas_entrantes_conceptos(organization_id,entrante_id,concepto_costo_id)
     VALUES(empresa,entradas[i],costos[i]);
   PERFORM public.aprobar_factura_proveedor(compras[i],true,NULL,(SELECT updated_at FROM public.proveedor_facturas WHERE id=compras[i]));
   PERFORM public.registrar_pago_proveedor_atomico(compras[i],dia+i-1,monto,'USD','Transferencia internacional',
     '',cuenta,'Orden de laboratorio',17+i/10.0,NULL,gen_random_uuid());
 END LOOP;
 -- Origen histórico aceptado con venta USD y costo MXN agregado después, sin TC.
 INSERT INTO public.cotizaciones(id,organization_id,cliente_id,folio,modo,tipo,estado,moneda,tipo_cambio_usd,subtotal,conceptos_venta)
   SELECT enviada,organization_id,cliente_id,'COTQA-MAR-3',q.modo,tipo,'Enviada',moneda,NULL,subtotal,conceptos_venta
   FROM public.cotizaciones q WHERE q.id=cot[1];
 INSERT INTO public.cotizacion_costos(organization_id,cotizacion_id,concepto,moneda,cantidad,costo_unitario)
   VALUES(empresa,cot[1],'Maniobras QA','MXN',1,780),(empresa,enviada,'Maniobras QA','MXN',1,780);
 -- Ni una aceptación comercial ni una liberación manual pueden omitir el TC por una bandera.
 FOREACH candidato IN ARRAY ARRAY[cot[1],enviada] LOOP
   FOREACH modo IN ARRAY ARRAY['off','on'] LOOP
     BEGIN
       PERFORM set_config('app.liberando_papelera',modo,true);
       UPDATE public.cotizaciones SET estado='Aceptada',embarque_id=NULL WHERE id=candidato;
       RAISE EXCEPTION 'Se aceptó una cotización mixta sin TC fuera de AG18';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_COT_TC_REQUERIDO:%' THEN RAISE; END IF; END;
   END LOOP;
 END LOOP;
 SELECT to_jsonb(q)-ARRAY['estado','embarque_id','updated_at'] INTO STRICT comercial
   FROM public.cotizaciones q WHERE q.id=cot[1] AND q.tipo_cambio_usd IS NULL;
 SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) INTO costos_cot FROM public.cotizacion_costos c WHERE c.cotizacion_id=cot[1];
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,embarque_id,numero,subtotal,iva,total,
   moneda,tipo_cambio,estado,fecha_emision,fecha_vencimiento,metodo_pago)
 VALUES(venta,empresa,cliente,'Cliente QA',emb[2],'FQA18',78200,0,78200,'MXN',1,'Pagada',dia,dia+10,'PUE');
 FOR i IN 1..2 LOOP
   IF EXISTS(SELECT FROM public.embarques WHERE id=emb[i] AND estado<>'Cerrado') THEN
     PERFORM public.forzar_cierre_embarque(emb[i],'FORZAR CIERRE');
   END IF;
 END LOOP;
 SELECT array_agg(p.id ORDER BY p.fecha_pago), array_agg(m.id ORDER BY p.fecha_pago) INTO pagos,movs
 FROM public.pagos_proveedor p JOIN public.bbva_movimientos m ON m.pago_proveedor_id=p.id
 WHERE p.proveedor_factura_id=ANY(compras) AND p.deleted_at IS NULL AND m.deleted_at IS NULL;
 IF cardinality(pagos) IS DISTINCT FROM 2 THEN RAISE EXCEPTION 'Se esperaban dos pagos y auxiliares de origen'; END IF;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
 VALUES(empresa,'AAA010101AAA',dia-40,'paused',true,'prueba','ensayo',false,false);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 SELECT empresa,actor,public._mcp_perfil(empresa,actor),k,k=huella,now()+interval '1 hour' FROM unnest(ARRAY[huella,lectura]) k;
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,doc::text,convert_to('Sintético','UTF8'),'laboratorio.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,empresa,cuenta,'USD',dia,'QA-18','Transferencia internacional',-monto,20000-monto,'laboratorio.pdf',linea::text,1,actor,doc::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(doc,empresa,cuenta,doc::text,'USD',dia,dia+1,'ensayo','AAA010101AAA',sha256(convert_to(doc::text,'UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(doc,1,'manual','verified',jsonb_build_object('opening',20000,'closing',20000-monto,'credits',0,'debits',monto,
   'creditCount',0,'debitCount',1,'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',-monto,
   'description','Transferencia internacional','reference','QA-18'))),actor,now());
 IF (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid='public.cotizaciones'::regclass
    AND t.tgname IN ('trg_cotizacion_zz_embarque_al_aceptar','trg_cotizacion_crear_handover')
    AND t.tgenabled IN ('O','A'))<>2 THEN RAISE EXCEPTION 'Faltan disparadores de alta automática'; END IF;
 IF (SELECT count(*) FROM public.cotizaciones q JOIN public.embarques e ON e.id=q.embarque_id AND e.cotizacion_id=q.id
    WHERE q.organization_id=empresa AND q.estado='En operación' AND q.id=ANY(cot) AND e.id=ANY(emb))<>2
   THEN RAISE EXCEPTION 'Faltan las cotizaciones ligadas'; END IF;
 IF EXISTS(SELECT FROM public.lp_outbox o WHERE o.org=empresa) THEN RAISE EXCEPTION 'Ya había eventos en la cola'; END IF;
 saldo:=public.saldo_cuenta_bancaria(cuenta);
 antes:=public._ag18_foto(empresa,emb,compras);
 seleccion:=jsonb_build_object('cuenta',cuenta,'origen',emb[1],'destino',emb[2],'facturaOrigen',compras[1],'facturaDestino',compras[2]);
 BEGIN
   PERFORM public.mcp_servicio(lectura,'previsualizar_consolidacion',seleccion||jsonb_build_object('destino',ajeno));
   RAISE EXCEPTION 'Acceso al expediente de otra empresa';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 vista:=public.mcp_servicio(lectura,'previsualizar_consolidacion',seleccion);
 IF vista->>'revision' IS NULL OR vista->>'apto' IS DISTINCT FROM 'true' OR vista->>'pagoOrigen' IS DISTINCT FROM pagos[1]::text
   OR (vista->>'importeCostoOrigen')::numeric IS DISTINCT FROM monto-165 OR (vista->>'importe')::numeric IS DISTINCT FROM monto
   OR vista->>'pagoDestino' IS DISTINCT FROM pagos[2]::text THEN RAISE EXCEPTION 'Previsualización inesperada %',vista; END IF;
 seleccion:=seleccion||jsonb_build_object('revision',vista->>'revision');
 FOREACH modo IN ARRAY ARRAY['preparar_correccion_pago_proveedor','preparar_consolidacion_compra','preparar_consolidacion_documentos'] LOOP
   consulta:=public.mcp_servicio(lectura,modo,seleccion);
   IF consulta IS NULL OR consulta ? 'error' THEN RAISE EXCEPTION 'Borrador incompleto % %',modo,consulta; END IF;
 END LOOP;
 IF EXISTS(SELECT FROM public.mcp_solicitudes s WHERE s.cuenta=ensayo.cuenta) THEN RAISE EXCEPTION 'Escritura en borrador'; END IF;
 pedido:=seleccion||jsonb_build_object('accion','consolidacion_embarques','clave',gen_random_uuid(),
   'motivo','Revisé las dos facturas y un solo cargo real','soporte','Orden de prueba AG18','costosRetirar',jsonb_build_array(sobrante));
 BEGIN
   PERFORM public.mcp_servicio(lectura,'preparar',pedido);
   RAISE EXCEPTION 'Lectura pudo proponer';
 EXCEPTION WHEN raise_exception OR insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 PERFORM pg_temp.rechazar_propuesta_ag18(huella,pedido-'soporte');
 PERFORM pg_temp.rechazar_propuesta_ag18(huella,pedido-'revision');
 PERFORM pg_temp.rechazar_propuesta_ag18(huella,pedido||'{"costosRetirar":[]}');
 PERFORM pg_temp.rechazar_propuesta_ag18(huella,pedido||jsonb_build_object('costosRetirar',jsonb_build_array(sobrante,sobrante)));
 PERFORM pg_temp.rechazar_propuesta_ag18(huella,pedido||jsonb_build_object('revision',repeat('f',64)));
 consulta:=jsonb_build_object('cuenta',cuenta,'statementId',doc,'version',1,'motivo','Clasificación de prueba del mismo cargo',
   'clave',gen_random_uuid(),'accion','clasificar','linea',linea,'naturaleza','Préstamo','soporte','Otro');
 -- En ambos órdenes el segundo intento debe devolver un conflicto. La subtransacción
 -- revierte la primera clasificación para hacer el resto de la prueba en la misma cuenta.
 BEGIN
   IF public.mcp_servicio(huella,'preparar',consulta)->>'id' IS NULL THEN RAISE EXCEPTION 'Falta clasificación'; END IF;
   PERFORM public.mcp_servicio(huella,'preparar',pedido);
   RAISE EXCEPTION 'Se consolidó una línea ya reservada';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
 propuesta:=public.mcp_servicio(huella,'preparar',pedido);
 BEGIN
   PERFORM public.mcp_servicio(huella,'preparar',consulta);
   RAISE EXCEPTION 'Se clasificó una línea ya reservada';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
 IF propuesta->>'id' IS NULL OR propuesta IS DISTINCT FROM public.mcp_servicio(huella,'preparar',pedido)
   OR propuesta::text LIKE '%Orden de prueba AG18%' OR propuesta::text LIKE '%Revisé las dos facturas%'
   OR (SELECT count(*) FROM public.mcp_solicitudes s WHERE s.cuenta=ensayo.cuenta)<>1
   OR antes IS DISTINCT FROM public._ag18_foto(empresa,emb,compras) THEN RAISE EXCEPTION 'Propuesta inválida %',propuesta; END IF;
 PERFORM set_config('request.jwt.claims',sesion,true);
 decision:=jsonb_build_object('cuenta',cuenta,'id',propuesta->'id','version',propuesta->'version',
   'motivo','Confirmé el cargo y revisé los dos documentos','revisionConfirmada',true,
   'consolidacionConfirmada',(seleccion-'cuenta')||jsonb_build_object('pagoOrigen',pagos[1],'pagoDestino',pagos[2]));
 PERFORM pg_temp.rechazar_ag18(empresa,decision-'revisionConfirmada');
 PERFORM pg_temp.rechazar_ag18(empresa,decision-'consolidacionConfirmada');
 PERFORM pg_temp.rechazar_ag18(empresa,decision#-'{consolidacionConfirmada,pagoDestino}');
 PERFORM pg_temp.rechazar_ag18(empresa,jsonb_set(decision,'{consolidacionConfirmada,pagoOrigen}',to_jsonb(pagos[2])));
 BEGIN
   PERFORM public.banco_operar(cuenta,'clasificar',jsonb_build_object('linea',linea,
     'versionLinea',(SELECT public.banco_version_linea(e) FROM public.banco_evidencias e WHERE e.id=linea),
     'naturaleza','Otro','soporte','Otro','detalle','Cambio concurrente simulado de evidencia','aclaracion',true));
   PERFORM pg_temp.rechazar_ag18(empresa,decision);
   RAISE EXCEPTION 'restaurar subtransacción' USING ERRCODE='ZX018';
 EXCEPTION WHEN SQLSTATE 'ZX018' THEN NULL; END;
 IF antes IS DISTINCT FROM public._ag18_foto(empresa,emb,compras) OR EXISTS(SELECT FROM public.embarque_consolidaciones c WHERE c.origen=emb[1])
   THEN RAISE EXCEPTION 'Cambio parcial antes de autorizar'; END IF;
 IF EXISTS(SELECT FROM public.lp_outbox o WHERE o.org=empresa) THEN RAISE EXCEPTION 'Cola anterior a la aprobación'; END IF;
 -- Forzar un fallo al final, después de las dos reaperturas y de reasignar la compra.
 -- Verificar la atomicidad también frente a un error al registrar el resultado.
 BEGIN
   PERFORM public.mcp_erp(empresa,'aprobar',decision);
   IF NOT EXISTS(SELECT FROM public.embarque_consolidaciones c WHERE c.origen=emb[1]) THEN RAISE EXCEPTION 'Sin resultado'; END IF;
   RAISE EXCEPTION 'Deshacer prueba de atomicidad' USING ERRCODE='ZX019';
 EXCEPTION WHEN SQLSTATE 'ZX019' THEN NULL; END;
 IF antes IS DISTINCT FROM public._ag18_foto(empresa,emb,compras) OR public.saldo_cuenta_bancaria(cuenta)<>saldo
    OR EXISTS(SELECT FROM public.embarque_consolidaciones c WHERE c.origen=emb[1])
    OR EXISTS(SELECT FROM public.mcp_solicitudes s WHERE s.id=(propuesta->>'id')::uuid AND s.acuse IS NOT NULL)
 THEN RAISE EXCEPTION 'El fallo dejó cambios parciales'; END IF;
 SET LOCAL ROLE authenticated;
 respuesta:=public.mcp_erp(empresa,'aprobar',decision);
 IF public.embarque_consolidacion(empresa,emb[1])#>>'{destino,id}' IS DISTINCT FROM emb[2]::text
    OR public.embarque_consolidacion(empresa,emb[2])#>>'{origen,id}' IS DISTINCT FROM emb[1]::text
    OR public.embarque_consolidacion(empresa_b,ajeno) IS NOT NULL
    OR EXISTS(SELECT FROM public.profit_por_embarque() x WHERE x.embarque_id=emb[1])
    OR public.operaciones_stats() IS NULL
 THEN RAISE EXCEPTION 'Consulta de historial o reportes incorrecta'; END IF;
 SET LOCAL ROLE postgres;
 SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) INTO cola FROM public.lp_outbox o WHERE o.org=empresa;
 IF respuesta IS DISTINCT FROM public.mcp_erp(empresa,'aprobar',decision)
   OR respuesta#>>'{acuse,pago}' IS DISTINCT FROM pagos[1]::text OR respuesta#>>'{acuse,movimiento}' IS DISTINCT FROM movs[1]::text
   THEN RAISE EXCEPTION 'Acuse inválido %',respuesta; END IF;
 consulta:=public.mcp_servicio(huella,'estado',jsonb_build_object('id',propuesta->'id'));
 IF consulta#>>'{acuse,pago}' IS DISTINCT FROM pagos[1]::text OR consulta::text LIKE '%Orden de prueba AG18%'
   OR consulta#>>'{acuse,estado}' IS DISTINCT FROM 'registrada' OR consulta::text LIKE '%Confirmé el cargo%'
   OR (SELECT count(*) FROM public.embarque_consolidaciones c WHERE c.origen=emb[1] AND c.destino=emb[2] AND c.actor=ensayo.actor)<>1
   OR (SELECT count(*) FROM public.pagos_proveedor p WHERE p.organization_id=empresa AND p.deleted_at IS NULL)<>1
   OR (SELECT count(*) FROM public.bbva_movimientos m WHERE m.organization_id=empresa AND m.deleted_at IS NULL)<>1
   OR NOT EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.id=movs[1] AND m.pago_proveedor_id=pagos[1] AND m.deleted_at IS NULL)
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo+monto
   OR NOT EXISTS(SELECT FROM public.facturas f WHERE f.id=venta AND f.estado='Pagada' AND f.embarque_id=emb[2] AND f.deleted_at IS NULL)
   OR EXISTS(SELECT FROM public.conceptos_costo c WHERE c.id=sobrante AND c.deleted_at IS NULL)
   OR NOT EXISTS(SELECT FROM public.conceptos_costo c WHERE c.embarque_id=emb[2] AND c.deleted_at IS NULL
                  AND c.proveedor_id=proveedor AND c.monto=ensayo.monto AND c.estado_liquidacion='Pagado')
   OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=emb[1] AND e.estado='Cancelado' AND e.deleted_at IS NULL)
   OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=emb[2] AND e.estado='Cerrado' AND e.deleted_at IS NULL)
   OR EXISTS(SELECT FROM public.lp_connections l WHERE l.org=empresa AND l.state<>'paused')
   THEN RAISE EXCEPTION 'Resultado incompleto %',consulta; END IF;
 IF NOT EXISTS(SELECT FROM public.cotizaciones q WHERE q.id=cot[1] AND q.estado='Aceptada' AND q.embarque_id IS NULL
      AND q.tipo_cambio_usd IS NULL AND to_jsonb(q)-ARRAY['estado','embarque_id','updated_at']=comercial)
   OR costos_cot IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.cotizacion_costos c WHERE c.cotizacion_id=cot[1])
   OR NOT EXISTS(SELECT FROM public.cotizaciones q WHERE q.id=cot[2] AND q.estado='En operación' AND q.embarque_id=emb[2])
   OR EXISTS(SELECT FROM public.embarques e WHERE e.organization_id=empresa AND e.id<>ALL(emb))
   OR EXISTS(SELECT FROM public.notificaciones_internas n WHERE n.organization_id=empresa AND n.tipo='handover' AND n.entidad_id=ANY(cot))
   OR EXISTS(SELECT FROM public.cotizacion_handovers h WHERE h.cotizacion_id=ANY(cot))
   THEN RAISE EXCEPTION 'La liberación alteró la cotización, generó borrador o notificó'; END IF;
 IF NOT EXISTS(SELECT FROM public.embarque_facturas_entrantes x JOIN public.embarque_facturas_entrantes_conceptos y ON y.entrante_id=x.id
       WHERE x.id=entradas[1] AND x.organization_id=empresa AND x.embarque_id=emb[2] AND x.deleted_at IS NULL
       AND x.estado='capturada' AND x.archivo_path='nota-1.pdf' AND x.archivo_hash=x.id::text AND x.proveedor_factura_id=compras[1]
       AND y.concepto_costo_id=costos[2] AND y.organization_id=empresa)
   OR NOT EXISTS(SELECT FROM public.embarque_facturas_entrantes x WHERE x.id=entradas[2] AND x.organization_id=empresa
       AND x.embarque_id=emb[2] AND x.deleted_at IS NULL AND x.estado='rechazada' AND x.proveedor_factura_id IS NULL
       AND x.archivo_path='nota-2.pdf' AND x.archivo_hash=x.id::text)
   THEN RAISE EXCEPTION 'Los adjuntos y vínculos de compra no quedaron íntegros'; END IF;
 IF cola IS NULL OR cola IS DISTINCT FROM (SELECT jsonb_agg(to_jsonb(o) ORDER BY o.id) FROM public.lp_outbox o WHERE o.org=empresa)
   OR NOT EXISTS(SELECT FROM public.lp_connections l WHERE l.org=empresa AND l.state='paused')
   OR EXISTS(SELECT FROM public.lp_outbox o WHERE o.org=empresa AND (o.status<>'queued' OR o.attempts<>0 OR o.poliza_id IS NOT NULL OR o.payload IS NOT NULL))
   THEN RAISE EXCEPTION 'Encolado o reintento inesperado del puente'; END IF;
 RAISE NOTICE 'Ensayo AG18 correcto. Cotizaciones sin borradores, dos documentos preservados, % eventos pendientes sin reanudar.',jsonb_array_length(cola);
END $prueba$;
ROLLBACK;
