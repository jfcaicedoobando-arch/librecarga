-- Sólo base aislada. No se requieren funciones o cambios a producción para este ensayo.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid();
 factura uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado uuid:=gen_random_uuid();
 intento uuid:=gen_random_uuid(); dia date:='2026-08-21'; datos jsonb; vista jsonb; resultado jsonb; aux jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba remesa AG06');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA','2026-01-01','paused',true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,org,'Cuenta prueba','BBVA','USD',70000,'2026-08-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
   VALUES(org,cuenta,'2026-09-03',gen_random_uuid()::text,'Prueba septiembre','T-10',133537.22);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(proveedor,org,'Proveedor marítimo de prueba','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
   folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo,
   estado,estado_aprobacion,tipo_cambio_usd)
 VALUES(factura,org,proveedor,'Proveedor marítimo de prueba',categoria,'FP-QA2607','DEBIT-QA-1263','2026-07-10','2026-08-10',
   'USD',6403,0,6403,'Operación histórica antes del arranque de embarques','Vigente','aprobada',17.5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,linea::text,convert_to('PDF de prueba','UTF8'),'sintetico.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
   archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,org,cuenta,'USD',dia,'SWIFT-QA','Transferencia internacional',-60435,9565,
   'sintetico.pdf',linea::text,1,actor,linea::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(estado,org,cuenta,linea::text,'USD',dia,dia,'prueba','AAA010101AAA',sha256(convert_to('remesa-qa','UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(estado,1,'manual','verified',jsonb_build_object('opening',70000,'closing',9565,'credits',0,'debits',60435,
   'creditCount',0,'debitCount',1,'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',-60435))),actor,now());
 datos:=jsonb_build_object('linea',linea,'cuenta',cuenta,'factura',factura,'importe',6403,'tipoCambio',16.9583,
   'statementId',estado,'version',1,'motivo','Omisión en la remesa de prueba','soporte','Orden SWIFT-QA, anexo de referencia de prueba');
 IF has_function_privilege('authenticated','public._ag06_pago_resumen(uuid,jsonb)','EXECUTE')
 OR has_function_privilege('anon','public.ag06_pago_historico(uuid,jsonb,text,uuid,boolean)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.ag06_pago_historico(uuid,jsonb,text,uuid,boolean)','EXECUTE')
 THEN RAISE EXCEPTION 'Permisos del pago histórico incorrectos'; END IF;
 BEGIN
   PERFORM public.registrar_pago_proveedor_atomico(factura,dia,6403,'USD','Transferencia internacional',
     'SWIFT-QA',cuenta,'Pago ordinario',16.9583,NULL,gen_random_uuid());
   RAISE EXCEPTION 'Se esperaba rechazo con LC_CUENTA_SALDO_INSUFICIENTE';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'LC_CUENTA_SALDO_INSUFICIENTE' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(gen_random_uuid(),datos);
   RAISE EXCEPTION 'Se esperaba rechazo con LC_PAGO_PERMISO';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'LC_PAGO_PERMISO' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('version',2));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_VERSION';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('linea',gen_random_uuid()));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_ACCESO';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_ACCESO' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('soporte','Orden'));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_DATOS';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_DATOS' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('factura',gen_random_uuid()));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_FACTURA';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_FACTURA' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('importe',6403.01));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_FACTURA';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_FACTURA' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('importe',60435.01));
   RAISE EXCEPTION 'Se esperaba rechazo con LC_BANCO_EXCESO';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'LC_BANCO_EXCESO' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('tipoCambio',0));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_IMPORTE';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_IMPORTE' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('importe',6403.001));
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_DATOS';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_DATOS' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos,vista->>'version',intento,false);
   RAISE EXCEPTION 'Se esperaba rechazo con LC_PAGO_VERSION';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'LC_PAGO_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos,'cambio',intento,true);
   RAISE EXCEPTION 'Se esperaba rechazo con LC_PAGO_VERSION';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'LC_PAGO_VERSION' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT FROM public.pagos_proveedor WHERE organization_id=org)
  OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=linea)
 THEN RAISE EXCEPTION 'Hubo efectos antes de autorizar'; END IF;
 vista:=public.ag06_pago_historico(org,datos);
 IF vista->>'estado' IS DISTINCT FROM 'propuesta' OR (vista->>'saldo')::numeric IS DISTINCT FROM -63537.22
   OR (vista->>'remanenteBanco')::numeric IS DISTINCT FROM 54032 THEN RAISE EXCEPTION 'Vista errónea %',vista; END IF;
 resultado:=public.ag06_pago_historico(org,datos,vista->>'version',intento,true);
 IF resultado->>'estado' IS DISTINCT FROM 'registrado' OR (public.saldo_factura_proveedor(factura)->>'saldo')::numeric IS DISTINCT FROM 0
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM -69940.22
   OR (SELECT count(*) FROM public.banco_aplicaciones b WHERE b.evidencia_id=linea AND b.importe=6403)<>1
   OR (SELECT count(*) FROM public.bitacora_actividad b WHERE b.organization_id=org AND b.accion='registrar_pago_historico')<>1
 THEN RAISE EXCEPTION 'Pago incorrecto %',resultado; END IF;
 IF public.ag06_pago_historico(org,datos,vista->>'version',intento,true) IS DISTINCT FROM resultado
 THEN RAISE EXCEPTION 'Reintento sin acuse'; END IF;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos||jsonb_build_object('importe',20),vista->>'version',intento,true);
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_CLAVE';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_CLAVE' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.ag06_pago_historico(org,datos,vista->>'version',gen_random_uuid(),true);
   RAISE EXCEPTION 'Se esperaba rechazo con MCP_FACTURA';
 EXCEPTION WHEN OTHERS THEN
   IF split_part(SQLERRM,':',1)<>'MCP_FACTURA' THEN RAISE; END IF;
 END;
 IF (SELECT count(*) FROM public.pagos_proveedor WHERE organization_id=org)<>1 OR
  (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=org AND pago_proveedor_id IS NOT NULL)<>1
 THEN RAISE EXCEPTION 'Duplicación del pago de proveedor'; END IF;
 RAISE NOTICE 'Registro histórico AG06 correcto, con vínculo único y auxiliar en saldo negativo.';
END $test$;
-- Segundo caso independiente de la remesa del 26 de agosto.
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid();
 factura uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado uuid:=gen_random_uuid();
 intento uuid:=gen_random_uuid(); dia date:='2026-08-26'; datos jsonb; vista jsonb; resultado jsonb; aux jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba remesa AG06');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA','2026-01-01','paused',true);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,org,'Cuenta prueba','BBVA','USD',70000,'2026-08-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
   VALUES(org,cuenta,'2026-09-03',gen_random_uuid()::text,'Prueba septiembre','T-10',133537.22);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(proveedor,org,'Proveedor marítimo de prueba','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
   folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo,
   estado,estado_aprobacion,tipo_cambio_usd)
 VALUES(factura,org,proveedor,'Proveedor marítimo de prueba',categoria,'FP-QA2608','DEBIT-QA-1264','2026-07-10','2026-08-10',
   'USD',5453,0,5453,'Operación histórica antes del arranque de embarques','Vigente','aprobada',17.5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,linea::text,convert_to('PDF de prueba','UTF8'),'sintetico.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
   archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,org,cuenta,'USD',dia,'SWIFT-QA2','Transferencia internacional',-40629,29371,
   'sintetico.pdf',linea::text,1,actor,linea::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(estado,org,cuenta,linea::text,'USD',dia,dia,'prueba','AAA010101AAA',sha256(convert_to('remesa-qa2','UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(estado,1,'manual','verified',jsonb_build_object('opening',70000,'closing',29371,'credits',0,'debits',40629,
   'creditCount',0,'debitCount',1,'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',-40629))),actor,now());
 datos:=jsonb_build_object('linea',linea,'cuenta',cuenta,'factura',factura,'importe',5453,'tipoCambio',16.9583,
   'statementId',estado,'version',1,'motivo','Omisión en la remesa de prueba','soporte','Orden SWIFT-QA2, anexo de referencia de prueba');
 vista:=public.ag06_pago_historico(org,datos);
 IF vista->>'estado' IS DISTINCT FROM 'propuesta'
   OR (vista->>'remanenteBanco')::numeric IS DISTINCT FROM 35176
   OR (vista->>'pendienteBanco')::numeric IS DISTINCT FROM 40629 THEN RAISE EXCEPTION 'Remesa incompleta %',vista; END IF;
 resultado:=public.ag06_pago_historico(org,datos,vista->>'version',intento,true);
 IF resultado->>'estado' IS DISTINCT FROM 'registrado' OR (public.saldo_factura_proveedor(factura)->>'saldo')::numeric IS DISTINCT FROM 0
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM -68990.22
   OR (SELECT count(*) FROM public.banco_aplicaciones b WHERE b.evidencia_id=linea AND b.importe=5453)<>1
   OR (SELECT count(*) FROM public.bitacora_actividad b WHERE b.organization_id=org AND b.accion='registrar_pago_historico')<>1
   OR public.ag06_pago_historico(org,datos,vista->>'version',intento,true) IS DISTINCT FROM resultado
 THEN RAISE EXCEPTION 'Registro duplicado o importe incorrecto %',resultado; END IF;
 RAISE NOTICE 'Segunda remesa AG06 correcta, USD 35,176 pendientes de vincular.';
END $test$;
ROLLBACK;
