-- Sólo base aislada. No se requieren funciones o cambios a producción para este ensayo.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.remesa(dia date, bruto numeric, faltante numeric, lista numeric[]) RETURNS void LANGUAGE plpgsql AS $test$
DECLARE
 llave text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'); partidas jsonb; devolver uuid; valor numeric; base jsonb; asociada uuid; p jsonb;
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid();
 factura uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado uuid:=gen_random_uuid();
 intento uuid:=gen_random_uuid();  datos jsonb; vista jsonb; resultado jsonb; aux jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba remesa AG06');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended) VALUES(org,'AAA010101AAA','2026-01-01','paused',true,'prueba','ensayo',false,false);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,org,'Cuenta prueba','BBVA','USD',70000,'2026-08-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
 VALUES(proveedor,org,'Proveedor marítimo de prueba','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
   folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo,
   estado,estado_aprobacion,tipo_cambio_usd)
 VALUES(factura,org,proveedor,'Proveedor marítimo de prueba',categoria,'FP-QA2607','DEBIT-QA-1263','2026-07-10','2026-08-10',
   'USD',faltante,0,faltante,'Operación histórica antes del arranque de embarques','Vigente','aprobada',17.5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,linea::text,convert_to('PDF de prueba','UTF8'),'sintetico.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
   archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,org,cuenta,'USD',dia,'SWIFT-QA','Transferencia internacional',-bruto,(70000-bruto),
   'sintetico.pdf',linea::text,1,actor,linea::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(estado,org,cuenta,linea::text,'USD',dia,dia,'prueba','AAA010101AAA',sha256(convert_to('remesa-qa','UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(estado,1,'manual','verified',jsonb_build_object('opening',70000,'closing',(70000-bruto),'credits',0,'debits',bruto,
   'creditCount',0,'debitCount',1,'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',-bruto))),actor,now());
 datos:=jsonb_build_object('linea',linea,'cuenta',cuenta,'factura',factura,'importe',faltante,'tipoCambio',16.9583,
   'statementId',estado,'version',1,'motivo','Omisión en la remesa de prueba','soporte','Orden SWIFT-QA, anexo de referencia de prueba');

 FOREACH valor IN ARRAY lista LOOP
   asociada:=gen_random_uuid();
   INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
     folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,justificacion_sin_vinculo,estado,estado_aprobacion,tipo_cambio_usd)
   VALUES(asociada,org,proveedor,'Proveedor marítimo de prueba',categoria,'QA-'||left(asociada::text,12),'2026-07-10','2026-08-10',
     'USD',valor,0,valor,'Operación histórica antes del arranque de embarques','Vigente','aprobada',17.5);
   PERFORM public.registrar_pago_proveedor_atomico(asociada,dia,valor,'USD','Transferencia internacional',
     'SWIFT-QA',cuenta,'Pago ordinario',16.9583,NULL,gen_random_uuid());
 END LOOP;
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,cargo)
   VALUES(org,cuenta,'2026-09-03',gen_random_uuid()::text,'Prueba septiembre','T-10',133537.22);

 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 VALUES(org,actor,public._mcp_perfil(org,actor),llave,true,now()+interval '1 hour');
 base:=jsonb_build_object('cuenta',cuenta,'linea',linea,'version',1,'statementId',estado,'proveedor',proveedor,'vista','remesa_proveedor');
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 vista:=public.mcp_servicio(llave,'consultar',base);
 IF (vista->>'diferencia')::numeric IS DISTINCT FROM faltante OR (vista->>'sumaCandidatos')::numeric IS DISTINCT FROM (bruto-faltante)
  THEN RAISE EXCEPTION 'Simulación incorrecta %',vista; END IF;
 p:=public.mcp_servicio(llave,'preparar',datos||jsonb_build_object('accion','pago_historico','clave',intento));
 devolver:=(p->>'id')::uuid;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 aux:=public.ag06_propuesta(devolver,'detalle');
 IF aux->>'estado' IS DISTINCT FROM 'pendiente' THEN RAISE EXCEPTION 'No se puede revisar %',aux; END IF;
 resultado:=public.ag06_propuesta(devolver,'aprobar',p->>'version');
 IF resultado IS DISTINCT FROM public.ag06_propuesta(devolver,'aprobar',p->>'version') THEN RAISE EXCEPTION 'Segundo pago'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 vista:=public.mcp_servicio(llave,'consultar',base);
 IF (vista->>'pendiente')::numeric IS DISTINCT FROM (bruto-faltante) OR (vista->>'diferencia')::numeric IS DISTINCT FROM 0
 THEN RAISE EXCEPTION 'Remanente incorrecto %',vista; END IF;
 SELECT jsonb_agg(jsonb_build_object('linea',linea,'movimiento',d->'movimiento','importe',d->'disponible')) INTO partidas
 FROM jsonb_array_elements(vista->'partidas') d WHERE (d->>'elegible')::boolean;
 IF jsonb_array_length(partidas)<>cardinality(lista) THEN RAISE EXCEPTION 'Candidatos incorrectos'; END IF;
 p:=public.mcp_servicio(llave,'preparar',jsonb_build_object('accion','vinculos','modo','remesa','partidas',partidas,'cuenta',cuenta,
   'statementId',estado,'version',1,'clave',gen_random_uuid(),'motivo','Orden cotejada con todas las notas de prueba'));
 IF p#>>'{resumen,partidas,0,documentos,0,tipo}' IS DISTINCT FROM 'pago' THEN RAISE EXCEPTION 'Sin trazabilidad de pago %',p; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 resultado:=public.mcp_erp(org,'aprobar',jsonb_build_object('id',p->'id','cuenta',cuenta,'version',p->'version','motivo','Orden verificada con los documentos del proveedor'));
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 vista:=public.mcp_servicio(llave,'consultar',base);
 IF (vista->>'pendiente')::numeric IS DISTINCT FROM 0 OR (vista->>'sumaCandidatos')::numeric IS DISTINCT FROM 0
 THEN RAISE EXCEPTION 'Saldo final sin conciliar %',vista; END IF;
 RAISE NOTICE 'Remesa % · % pagos anteriores, USD % vinculados, sin diferencia',dia,cardinality(lista),faltante;
 SET LOCAL ROLE postgres;
END $test$;
SELECT pg_temp.remesa('2026-08-21',60435,6403,ARRAY[5453,5453,12211,5353,6553,6553,6403,6053]);
SELECT pg_temp.remesa('2026-08-26',40629,5453,ARRAY[5811,5648,12411,5953,5353]);
ROLLBACK;
