-- Caso 351 enteramente sintético. Cada autorización se tramita por la RPC
-- normal, sin modificar el estado de pausa ni invocar servicios de timbrado.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.fallar_aplicacion_351() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('prueba.fallo351',true)='si' THEN
   IF NOT EXISTS(SELECT FROM public.pagos_proveedor pp WHERE pp.id=NEW.pago_proveedor_id AND pp.es_anticipo_aplicado)
   THEN RAISE EXCEPTION 'El fallo no alcanzó el pago'; END IF;
   RAISE EXCEPTION 'FALLO_APLICACION_351';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fallo_aplicacion_351 BEFORE INSERT ON public.anticipos_aplicaciones
 FOR EACH ROW EXECUTE FUNCTION pg_temp.fallar_aplicacion_351();

CREATE FUNCTION pg_temp.foto_351(empresa uuid) RETURNS jsonb LANGUAGE sql AS $$
 WITH previa AS (
   SELECT id FROM public.proveedor_facturas WHERE organization_id=empresa AND folio_proveedor='QA-ORIGINAL'
 )
 SELECT jsonb_build_object('ventas',(SELECT jsonb_agg(f ORDER BY f.id) FROM public.facturas f WHERE f.organization_id=empresa),
   'rep',(SELECT jsonb_agg(p ORDER BY p.id) FROM public.pagos_factura p WHERE p.organization_id=empresa),
   'renglones',(SELECT jsonb_agg(jsonb_build_array(pc,c) ORDER BY pc.id)
     FROM public.proveedor_facturas_conceptos pc LEFT JOIN public.conceptos_costo c ON c.id=pc.concepto_costo_id
     WHERE pc.proveedor_factura_id IN (SELECT id FROM previa)),
   'aplicaciones',(SELECT jsonb_agg(a ORDER BY a.id) FROM public.anticipos_aplicaciones a
     WHERE a.proveedor_factura_id IN (SELECT id FROM previa)),
   'movimientos',(SELECT jsonb_agg(m ORDER BY m.id) FROM public.bbva_movimientos m WHERE m.organization_id=empresa),
   'vinculos',(SELECT jsonb_agg(v ORDER BY v.id) FROM public.banco_aplicaciones v
     JOIN public.banco_evidencias b ON b.id=v.evidencia_id WHERE b.organization_id=empresa))
$$;
CREATE FUNCTION pg_temp.autorizar_351(llave text,datos jsonb,frase text) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE propuesta jsonb; firma jsonb; recibo jsonb;
BEGIN
 propuesta:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos);
 IF propuesta->>'estado' IS DISTINCT FROM 'pendiente' OR propuesta?'sello'
 THEN RAISE EXCEPTION 'No se pudo preparar %',propuesta; END IF;
 firma:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion',frase);
 recibo:=public.mcp_operacion_embarque(llave,NULL,datos->>'accion',firma);
 IF recibo->>'estado' IS DISTINCT FROM 'registrada'
   OR recibo IS DISTINCT FROM public.mcp_operacion_embarque(llave,NULL,datos->>'accion',firma)
   OR recibo IS DISTINCT FROM public.mcp_operacion_embarque(llave,NULL,'estado',
      jsonb_build_object('id',propuesta->'id','familia','operativa'))
 THEN RAISE EXCEPTION 'Acuse o reintento incorrecto %',recibo; END IF;
 RETURN recibo->'acuse';
END $$;

CREATE FUNCTION pg_temp.preparar_351(sobreasignada boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cli uuid:=gen_random_uuid(); prov uuid:=gen_random_uuid();
 categoria uuid:=gen_random_uuid(); envio uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); acceso uuid:=gen_random_uuid();
 doc uuid:=gen_random_uuid(); lineas uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; importes numeric[]:=ARRAY[495,69.60];
 compra uuid:=gen_random_uuid(); original uuid:=gen_random_uuid(); libre uuid:=gen_random_uuid(); venta uuid:=gen_random_uuid();
 ajuste uuid:=gen_random_uuid(); asignado numeric:=CASE WHEN sobreasignada THEN 550 ELSE 435 END;
 dia date:=date '2026-09-02'; fecha date:=date '2026-08-03'; i integer; ant public.anticipos_proveedor;
 mov public.bbva_movimientos; llave text:=encode(sha256(convert_to(acceso::text,'UTF8')),'hex');
 anticipos uuid[]:='{}'; comun jsonb; consulta jsonb; recibo jsonb; alta uuid; foto jsonb; pedido jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre,rfc) VALUES(empresa,'Compras de prueba','AAA010101AAA');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(empresa,'AAA010101AAA',fecha-30,'paused',true,empresa::text,'sintetica',false,false);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.clientes(id,organization_id,nombre,email,sin_comision)
 VALUES(cli,empresa,'Cliente sintético','prueba@example.test',true);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(prov,empresa,'Proveedor nacional de prueba','Logistico','Naviera','Nacional');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,empresa,'Pruebas');
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,tipo_servicio,estado,tipo_cambio_usd,bl_master)
 VALUES(envio,empresa,cli,'ELIMP09351','Marítimo','Importación','LCL','EIR',18,'BL-QA-351');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Prueba','BBVA','USD',5000,fecha-1);
 -- Presupuesto histórico ya ajustado. La operación MCP sólo puede tomar el costo libre.
 INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,moneda,monto,origen)
 VALUES(original,empresa,envio,prov,'Flete original','USD',550,'manual'),
       (ajuste,empresa,envio,prov,'Ajuste histórico','USD',-115,'ajuste_factura_proveedor'),
       (libre,empresa,envio,prov,'Cinco unidades','USD',60,'manual');
 INSERT INTO public.proveedor_facturas(id,organization_id,embarque_id,proveedor_id,proveedor_nombre,folio_proveedor,
   categoria_presupuesto_id,fecha_emision,moneda,tipo_cambio_usd,subtotal,iva,total,estado,archivo_pdf_url)
 VALUES(compra,empresa,envio,prov,'Proveedor nacional de prueba','QA-ORIGINAL',categoria,fecha,'USD',18,435,69.60,504.60,
   'Vigente','prueba.pdf');
 -- Como en audit124_130, la base del documento y el reparto son distintos.
 -- Sólo la asignación positiva entra al reparto. El ajuste conserva su vínculo.
 IF NOT sobreasignada THEN
   INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,descripcion,cantidad,monto)
   VALUES(empresa,compra,'Base del documento previo',1,435);
 END IF;
 INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
 VALUES(empresa,compra,original,'Flete original',1,asignado),
       (empresa,compra,ajuste,'Ajuste histórico',1,-115);
 PERFORM public.aprobar_factura_proveedor(compra,true,NULL,(SELECT updated_at FROM public.proveedor_facturas WHERE id=compra));
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(dia,18,dia-1) ON CONFLICT DO NOTHING;
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,
   fecha_vencimiento,moneda,tipo_cambio,subtotal,total,estado,metodo_pago,ambiente)
 VALUES(venta,empresa,cli,'Cliente sintético','QA-351',envio,dia,dia+5,'USD',18,1000,1000,'Borrador','PPD','sandbox');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
 VALUES(venta,empresa,envio,'Servicio de prueba',1,1000,1000,'USD');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=venta;
 INSERT INTO public.pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura)
 VALUES(empresa,venta,dia,1160,'USD',18,1160);
 UPDATE public.pagos_factura SET estado_rep='Timbrado',serie_rep='P',folio_rep=351,uuid_rep=gen_random_uuid()::text,
   timbrado_rep_en=now() WHERE factura_id=venta;
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,doc::text,convert_to('Estado sintético','UTF8'),'prueba.pdf',actor);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(doc,empresa,cuenta,doc::text,'USD',dia,dia,'prueba','AAA010101AAA',sha256(convert_to(doc::text,'UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(doc,1,'manual','verified',jsonb_build_object('opening',5000,'closing',4435.40,'credits',0,'debits',564.60,
   'creditCount',0,'debitCount',2,'lines',jsonb_build_array(
      jsonb_build_object('id',lineas[1],'date',dia,'amount',-495),
      jsonb_build_object('id',lineas[2],'date',dia,'amount',-69.60))),actor,now());
 FOR i IN 1..2 LOOP
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(lineas[i],empresa,cuenta,'USD',dia,'QA-ANT-'||i,'Transferencia',-importes[i],
     CASE WHEN i=1 THEN 4505 ELSE 4435.40 END,'prueba.pdf',lineas[i]::text,1,actor,doc::text);
   ant:=public.registrar_anticipo_proveedor(prov,importes[i],'USD',dia,17.78,'Transferencia','QA-ANT-'||i,
     cuenta,'Anticipo de prueba',envio,gen_random_uuid());
   anticipos:=array_append(anticipos,ant.id);
   SELECT * INTO STRICT mov FROM public.bbva_movimientos m WHERE m.anticipo_proveedor_id=ant.id;
   PERFORM public.banco_operar(cuenta,'confirmar',jsonb_build_object('solicitud',gen_random_uuid(),
     'partidas',jsonb_build_array(jsonb_build_object('linea',lineas[i],'movimiento',mov.id,'importe',importes[i],
       'motivo','Transferencia identificada en estado de prueba',
       'versionLinea',(SELECT public.banco_version_linea(e) FROM public.banco_evidencias e WHERE e.id=lineas[i]),
       'version',(SELECT m.xmin::text FROM public.bbva_movimientos m WHERE m.id=mov.id),
       'versionSaldo',public.banco_version_saldo(mov,0)))));
   PERFORM public.aplicar_anticipo_a_factura(ant.id,compra,CASE WHEN i=1 THEN 435 ELSE 69.60 END,dia,gen_random_uuid());
 END LOOP;
 foto:=pg_temp.foto_351(empresa);
 IF jsonb_array_length(foto->'aplicaciones') IS DISTINCT FROM 2
   OR NOT EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.proveedor_factura_id=compra
     AND a.anticipo_id=anticipos[1] AND a.monto_aplicado=435 AND a.deleted_at IS NULL)
   OR NOT EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.proveedor_factura_id=compra
     AND a.anticipo_id=anticipos[2] AND a.monto_aplicado=69.60 AND a.deleted_at IS NULL)
 THEN RAISE EXCEPTION 'Aplicaciones previas incorrectas'; END IF;
 IF jsonb_array_length(foto->'movimientos')<>2 OR jsonb_array_length(foto->'vinculos')<>2
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM 4435.40
 THEN RAISE EXCEPTION 'Auxiliar inicial incorrecto'; END IF;
 INSERT INTO public.mcp_accesos(id,org,persona,perfil,preparar,huella,vence)
 VALUES(acceso,empresa,actor,public._mcp_perfil(empresa,actor),true,llave,clock_timestamp()+interval '1 hour');
 PERFORM public.configurar_operaciones_mcp(acceso,ARRAY['capturar_nacional','aprobar_inicial','aplicar_remanente','cerrar']);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 comun:=jsonb_build_object('embarque',envio,'motivo','Soporte sintético del embarque revisado');
 consulta:=public.mcp_operacion_embarque(llave,NULL,'remanentes',jsonb_build_object('embarque',envio,'proveedor',prov));
 IF jsonb_array_length(consulta->'anticipos') IS DISTINCT FROM 2 OR NOT EXISTS(
   SELECT FROM jsonb_array_elements(consulta->'anticipos') a WHERE a->>'anticipo'=anticipos[1]::text AND a->>'conciliado'='true'
     AND (a->>'disponible')::numeric=60 AND (a->>'aplicado')::numeric=435 AND a#>>'{aplicaciones,0,factura}'=compra::text)
   OR consulta::text LIKE '%QA-ANT-%' OR consulta::text LIKE '%selloBanco%'
 THEN RAISE EXCEPTION 'Remanentes no acreditados %',consulta; END IF;
 recibo:=pg_temp.autorizar_351(llave,comun||jsonb_build_object('accion','capturar_nacional','clave',gen_random_uuid(),
   'costo',libre,'proveedor',prov,'categoria',categoria,'moneda','USD','fecha',fecha,'tipoCambio','18',
   'referencia','NF-351','cantidad',5,'unitario','12.00','soporte','BL-QA-351','origen','inferencia'),
   'CAPTURAR COMPRA NO FISCAL');
 alta:=(recibo->>'factura')::uuid;
 pedido:=comun||jsonb_build_object('accion','aplicar_remanente','clave',gen_random_uuid(),
   'factura',alta,'anticipo',anticipos[1],'importe','60.00');
 consulta:=public.mcp_operacion_embarque(llave,NULL,'preparar',pedido||jsonb_build_object('clave',gen_random_uuid()));
 IF NOT (consulta->'bloqueos' ? 'factura_no_aprobada') OR consulta?'despues'
 THEN RAISE EXCEPTION 'Aceptó compra pendiente %',consulta; END IF;
 PERFORM pg_temp.autorizar_351(llave,comun||jsonb_build_object(
   'accion','aprobar_inicial','clave',gen_random_uuid(),'factura',alta),'APROBAR COMPRA INICIAL');
 SET LOCAL ROLE postgres;
 IF NOT EXISTS(SELECT FROM public.proveedor_facturas f JOIN public.proveedor_facturas_conceptos pc ON pc.proveedor_factura_id=f.id
     WHERE f.id=alta AND f.total=60 AND f.iva=0 AND f.uuid_fiscal IS NULL AND f.fecha_emision=fecha
       AND pc.concepto_costo_id=libre AND pc.cantidad=5 AND pc.monto=12 AND f.estado_aprobacion='aprobada')
   OR NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos pc WHERE pc.proveedor_factura_id=compra
       AND pc.concepto_costo_id=original AND pc.cantidad=1 AND pc.monto=asignado)
   OR NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos pc WHERE pc.proveedor_factura_id=compra
       AND pc.concepto_costo_id=ajuste AND pc.cantidad=1 AND pc.monto=-115)
   OR (SELECT count(*) FROM public.conceptos_costo c WHERE c.embarque_id=envio)<>3
   OR foto IS DISTINCT FROM pg_temp.foto_351(empresa)
 THEN RAISE EXCEPTION 'Compra incorrecta o movimiento previo alterado'; END IF;
 RETURN jsonb_build_object('llave',llave,'datos',pedido,'empresa',empresa,'foto',foto,'cuenta',cuenta,
    'compra',compra,'otroAnticipo',anticipos[2]);
END $$;
-- Otro identificador no distingue dos copias de la misma salida. Las
-- variantes se revierten antes de seguir con las aplicaciones válidas.
CREATE FUNCTION pg_temp.origen_351(llave text,datos jsonb,propuesta jsonb,firma jsonb,actor uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
 tipo text; prov uuid; consulta jsonb; vista jsonb; ref text; e public.banco_evidencias;
BEGIN
 FOREACH tipo IN ARRAY ARRAY['referencia_distinta','evidencia','movimiento','anticipo','ambos'] LOOP
  BEGIN
   SET LOCAL ROLE postgres;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   SELECT * INTO STRICT e FROM public.banco_evidencias WHERE id=(propuesta->>'linea')::uuid;
   SELECT proveedor_id INTO STRICT prov FROM public.anticipos_proveedor WHERE id=(datos->>'anticipo')::uuid;
   ref:='  '||lower(e.referencia)||'  ';
   IF tipo IN ('referencia_distinta','evidencia') THEN
     INSERT INTO public.banco_evidencias(organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
       archivo,huella,ocurrencia,autor,origen)
     VALUES(e.organization_id,e.cuenta_id,e.moneda,e.fecha,CASE WHEN tipo='evidencia' THEN ref ELSE 'OTRA' END,
       e.concepto,e.importe,e.saldo,e.archivo,gen_random_uuid()::text,2,actor,e.origen);
   ELSIF tipo='movimiento' THEN
     INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,hash_dedupe)
     VALUES(e.organization_id,e.cuenta_id,e.fecha,e.concepto,ref,-e.importe,gen_random_uuid()::text);
   ELSIF tipo='anticipo' THEN
     INSERT INTO public.anticipos_proveedor(organization_id,cuenta_bancaria_id,fecha_anticipo,referencia,monto,
       moneda,tipo_cambio_usd,saldo_disponible,proveedor_id,embarque_id,created_by)
     VALUES(e.organization_id,e.cuenta_id,e.fecha,ref,-e.importe,'USD',17.78,-e.importe,prov,(datos->>'embarque')::uuid,actor);
   ELSE
     PERFORM public.registrar_anticipo_proveedor(prov,-e.importe,'USD',e.fecha,17.78,'Transferencia',ref,
       e.cuenta_id,'Segundo anticipo sintético',(datos->>'embarque')::uuid,gen_random_uuid());
   END IF;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   consulta:=public.mcp_operacion_embarque(llave,NULL,'remanentes',jsonb_build_object('embarque',datos->'embarque','proveedor',prov));
   vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
   IF NOT EXISTS(SELECT FROM jsonb_array_elements(consulta->'anticipos') a WHERE a->'anticipo'=datos->'anticipo'
      AND (a->>'conciliado')::boolean=(tipo='referencia_distinta')
      AND coalesce((a->>'posibleDuplicado')::boolean,false)=(tipo<>'referencia_distinta'))
   THEN RAISE EXCEPTION 'Identificación incorrecta del origen por %',tipo; END IF;
   IF tipo='referencia_distinta' THEN
     IF vista->>'estado' IS DISTINCT FROM 'pendiente' THEN RAISE EXCEPTION 'Confundió cargas con distinta referencia'; END IF;
   ELSE
     IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'posible_duplicado')
        OR vista?'despues' THEN RAISE EXCEPTION 'Proyectó un origen duplicado por %',tipo; END IF;
     BEGIN
       PERFORM public.mcp_operacion_embarque(llave,NULL,'aplicar_remanente',firma);
       RAISE EXCEPTION 'Aceptó una propuesta anterior al duplicado por %',tipo;
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
   END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 END LOOP;
END $$;
DO $prueba$
DECLARE
 caso jsonb:=pg_temp.preparar_351(); datos jsonb:=caso->'datos'; llave text:=caso->>'llave';
 empresa uuid:=(caso->>'empresa')::uuid; envio uuid:=(datos->>'embarque')::uuid; cuenta uuid:=(caso->>'cuenta')::uuid;
 factura uuid:=(datos->>'factura')::uuid; propuesta jsonb; firma jsonb; recibo jsonb; vista jsonb; rentabilidad jsonb;
 frase text:='APLICAR REMANENTE'; actor uuid;
BEGIN
 IF has_function_privilege('authenticated','mcp_privado.aplicar_anticipo(uuid,uuid,numeric,date,uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('service_role','mcp_privado.ejecutar_remanente(mcp_privado.operaciones_embarque)','EXECUTE')
 THEN RAISE EXCEPTION 'Se expuso el motor interno'; END IF;
 SELECT persona INTO STRICT actor FROM public.mcp_accesos WHERE huella=llave;
 SET LOCAL ROLE service_role;
 vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid(),'importe','60.01'));
 IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'saldo_insuficiente')
   OR vista ?| ARRAY['antes','despues']
 THEN RAISE EXCEPTION 'Aceptó o proyectó un centavo de más %',vista; END IF;
 vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid(),
    'anticipo',caso->'otroAnticipo'));
 IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'anticipo_no_disponible')
   OR vista ?| ARRAY['antes','despues']
 THEN RAISE EXCEPTION 'Aceptó anticipo consumido'; END IF;
 BEGIN
   SET LOCAL ROLE postgres;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   UPDATE public.proveedor_facturas SET moneda='MXN',tipo_cambio_usd=1 WHERE id=factura;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
   IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'factura_incompatible')
      OR vista ?| ARRAY['antes','despues']
   THEN RAISE EXCEPTION 'Mezcló saldos de distintas monedas %',vista; END IF;
   RAISE EXCEPTION 'FIN_MONEDA_351';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FIN_MONEDA_351' THEN RAISE; END IF; END;
 propuesta:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos);
 IF propuesta->>'estado' IS DISTINCT FROM 'pendiente' OR propuesta?'sello' OR propuesta->>'fechaBanco'<>'2026-09-02'
   OR (propuesta->>'tipoCambio')::numeric IS DISTINCT FROM 17.78 OR (propuesta->>'original')::numeric IS DISTINCT FROM 495
   OR (propuesta#>>'{antes,saldoAnticipo}')::numeric IS DISTINCT FROM 60
   OR (propuesta#>>'{antes,saldoFactura}')::numeric IS DISTINCT FROM 60
   OR (propuesta#>>'{despues,saldoCuenta}')::numeric IS DISTINCT FROM 4435.40
   OR propuesta IS DISTINCT FROM public.mcp_operacion_embarque(llave,NULL,'preparar',datos)
 THEN RAISE EXCEPTION 'Propuesta incorrecta %',propuesta; END IF;
 firma:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion',frase);
 PERFORM pg_temp.origen_351(llave,datos,propuesta,firma,actor);
 BEGIN
   PERFORM public.mcp_operacion_embarque(llave,NULL,'aplicar_remanente',firma||'{"revision":"otra"}');
   RAISE EXCEPTION 'Aceptó otra versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_operacion_embarque(llave,NULL,'preparar',datos||'{"importe":"59.00"}');
   RAISE EXCEPTION 'Ignoró cambio de importe con misma clave';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   SET LOCAL ROLE postgres;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
   PERFORM public.banco_operar(cuenta,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),
     'partidas',jsonb_build_array(jsonb_build_object('vinculo',propuesta->'vinculo','motivo','Reversión sintética'))));
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   SET LOCAL ROLE service_role;
   vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
   IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'conciliacion_incompleta')
   THEN RAISE EXCEPTION 'Ignoró la reversión'; END IF;
   PERFORM public.mcp_operacion_embarque(llave,NULL,'aplicar_remanente',firma);
   RAISE EXCEPTION 'Confirmó tras perder la conciliación';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   PERFORM set_config('prueba.fallo351','si',true);
   PERFORM public.mcp_operacion_embarque(llave,NULL,'aplicar_remanente',firma);
   RAISE EXCEPTION 'No se ejecutó el fallo inducido';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FALLO_APLICACION_351' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 IF (SELECT count(*) FROM public.pagos_proveedor WHERE organization_id=empresa)<>2
   OR (SELECT count(*) FROM public.anticipos_aplicaciones WHERE organization_id=empresa)<>2
   OR EXISTS(SELECT FROM mcp_privado.operaciones_embarque WHERE id=(propuesta->>'id')::uuid AND acuse IS NOT NULL)
   OR caso->'foto' IS DISTINCT FROM pg_temp.foto_351(empresa)
 THEN RAISE EXCEPTION 'El fallo conservó efectos parciales'; END IF;
 SET LOCAL ROLE service_role;
 -- Ensayar dos aplicaciones efectivas y volver a la fotografía inicial para
 -- comprobar la aplicación íntegra independiente sobre exactamente los mismos datos.
 BEGIN
   recibo:=pg_temp.autorizar_351(llave,datos||jsonb_build_object('clave',gen_random_uuid(),'importe','20.00'),frase);
   IF (recibo#>>'{despues,saldoAnticipo}')::numeric IS DISTINCT FROM 40
     OR (recibo#>>'{despues,saldoFactura}')::numeric IS DISTINCT FROM 40
   THEN RAISE EXCEPTION 'Aplicación parcial incorrecta'; END IF;
   vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid(),'importe','20.00'));
   IF vista->>'estado' IS DISTINCT FROM 'devuelta' OR NOT (vista->'bloqueos' ? 'posible_duplicado')
     OR vista?'despues'
   THEN RAISE EXCEPTION 'Permitió repetir la aplicación parcial'; END IF;
   BEGIN
     PERFORM public.mcp_operacion_embarque(llave,NULL,'aplicar_remanente',firma);
     RAISE EXCEPTION 'Ignoró el cambio de saldo';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
   recibo:=pg_temp.autorizar_351(llave,datos||jsonb_build_object('clave',gen_random_uuid(),'importe','40.00'),frase);
   SET LOCAL ROLE postgres;
   IF (recibo#>>'{despues,saldoAnticipo}')::numeric IS DISTINCT FROM 0
     OR (SELECT count(*) FROM public.anticipos_aplicaciones WHERE proveedor_factura_id=factura)<>2
     OR caso->'foto' IS DISTINCT FROM pg_temp.foto_351(empresa) THEN RAISE EXCEPTION 'Segundo parcial incorrecto'; END IF;
   RAISE EXCEPTION 'FIN_PARCIALES_351';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'FIN_PARCIALES_351' THEN RAISE; END IF; END;
 recibo:=pg_temp.autorizar_351(llave,datos,frase);
 SET LOCAL ROLE postgres;
 IF (recibo#>>'{despues,saldoAnticipo}')::numeric IS DISTINCT FROM 0
   OR (recibo#>>'{despues,saldoFactura}')::numeric IS DISTINCT FROM 0
   OR (recibo#>>'{despues,saldoCuenta}')::numeric IS DISTINCT FROM 4435.40
   OR recibo->'vinculo' IS DISTINCT FROM propuesta->'vinculo'
   OR (SELECT count(*) FROM public.anticipos_aplicaciones WHERE organization_id=empresa)<>3
   OR (SELECT count(*) FROM public.pagos_proveedor WHERE organization_id=empresa)<>3
   OR EXISTS(SELECT FROM public.anticipos_proveedor WHERE organization_id=empresa AND saldo_disponible<>0)
   OR EXISTS(SELECT FROM public.v_proveedor_facturas_saldo WHERE organization_id=empresa AND saldo<>0)
   OR NOT EXISTS(SELECT FROM public.pagos_proveedor t WHERE t.id=(recibo->>'pago')::uuid
      AND t.proveedor_factura_id=factura AND t.monto=60 AND t.es_anticipo_aplicado AND t.created_by=actor
      AND t.fecha_pago='2026-09-02' AND t.tipo_cambio_usd=17.78)
   OR caso->'foto' IS DISTINCT FROM pg_temp.foto_351(empresa)
 THEN RAISE EXCEPTION 'Saldos o pagos incorrectos %',recibo; END IF;
 SELECT mcp_privado.rentabilidad(e,0) INTO rentabilidad FROM public.embarques e WHERE e.id=envio;
 IF rentabilidad->'completa' IS DISTINCT FROM 'true' OR (rentabilidad->>'conceptosSinSoporte')::int IS DISTINCT FROM 0
   OR (rentabilidad->>'ventaMxn')::numeric IS DISTINCT FROM 18000 OR (rentabilidad->>'costoMxn')::numeric IS DISTINCT FROM 8910
   OR (rentabilidad->>'utilidadMxn')::numeric IS DISTINCT FROM 9090 OR (rentabilidad->>'margenPct')::numeric IS DISTINCT FROM 50.50
 THEN RAISE EXCEPTION 'Utilidad incompleta %',rentabilidad; END IF;
 SET LOCAL ROLE service_role;
 IF recibo->>'estadoEmbarque'='Cerrado' THEN
   IF recibo#>'{cierre,automatico}' IS DISTINCT FROM 'true' OR recibo#>>'{cierre,registro}' IS NULL
      OR recibo#>'{cierre,bloqueos}' IS DISTINCT FROM '[]'
   THEN RAISE EXCEPTION 'Acuse de cierre automático incompleto %',recibo; END IF;
 ELSE
   PERFORM pg_temp.autorizar_351(llave,jsonb_build_object('accion','cerrar','clave',gen_random_uuid(),'embarque',envio,
     'motivo','Validaciones ordinarias de cierre verificadas'),'CERRAR EMBARQUE');
 END IF;
 SET LOCAL ROLE postgres;
 IF NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=envio AND e.estado='Cerrado'
      AND e.cerrado_snapshot->>'forzado_admin'='false')
   OR (SELECT count(*) FROM public.cierre_embarque_log l WHERE l.embarque_id=envio
      AND l.accion IN ('cerrar','cerrar_automatico'))<>1
   OR caso->'foto' IS DISTINCT FROM pg_temp.foto_351(empresa)
 THEN RAISE EXCEPTION 'Cierre incorrecto o alteración del REP'; END IF;
END $prueba$;

-- Con ambos vínculos por sus importes brutos, el reparto positivo de 550
-- supera la base de 435. Una aplicación parcial debe preservar el diagnóstico
-- de P&L, los vínculos originales y el bloqueo ordinario por saldo pendiente.
DO $historico$
DECLARE
 caso jsonb:=pg_temp.preparar_351(true); datos jsonb:=caso->'datos'; recibo jsonb; margen jsonb;
BEGIN
 SET LOCAL ROLE service_role;
 recibo:=pg_temp.autorizar_351(caso->>'llave',datos||'{"importe":"20.00"}','APLICAR REMANENTE');
 SET LOCAL ROLE postgres;
 SELECT mcp_privado.rentabilidad(e,0) INTO STRICT margen FROM public.embarques e WHERE e.id=(datos->>'embarque')::uuid;
 IF margen->'completa' IS DISTINCT FROM 'false' OR margen->'margenPct' IS DISTINCT FROM 'null'
   OR NOT (margen->'motivos' ? 'sobreasignacion')
   OR (recibo#>>'{despues,saldoFactura}')::numeric IS DISTINCT FROM 40
   OR recibo#>'{cierre,automatico}' IS DISTINCT FROM 'false' OR NOT (recibo#>'{cierre,bloqueos}' ? 'cxp_pagada')
   OR caso->'foto' IS DISTINCT FROM pg_temp.foto_351((caso->>'empresa')::uuid)
 THEN RAISE EXCEPTION 'El reparto histórico se alteró o se dio por completo %, %',margen,recibo; END IF;
END $historico$;
ROLLBACK;
