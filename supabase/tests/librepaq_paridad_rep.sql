-- Dos fechas y tres valuaciones distintas. Sólo la semilla del 1 histórico
-- precede a la validación de 0250. Todo el canje recorre los controles reales.
BEGIN;
DO $test$
DECLARE
 o uuid:=gen_random_uuid(); actor_ uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 f uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); ct uuid:=gen_random_uuid();
 original_ uuid:=gen_random_uuid(); nuevo uuid:=gen_random_uuid(); dia date:=public.fecha_negocio_mx()-8;
 pago_ uuid; mov uuid; ev uuid:=gen_random_uuid(); p public.pagos_factura;
 d jsonb; fiscal_ jsonb; intento uuid; xml_ text:=o||'/rep/'||original_||'.xml';
 otra_cuenta uuid:=gen_random_uuid(); cobro jsonb; rep jsonb; antes jsonb; aplica uuid;
BEGIN
 IF has_function_privilege('authenticated','public.lp_paridad_cobro(uuid,uuid)','EXECUTE')
   OR has_function_privilege('anon','public.lp_paridad_cobro(uuid,uuid)','EXECUTE')
   OR has_function_privilege('service_role','public.lp_paridad_cobro(uuid,uuid)','EXECUTE')
   THEN RAISE EXCEPTION 'La paridad debe seguir siendo interna'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(o,'Organización fiscal de prueba');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor_,'rep-v2@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(o,actor_,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor_,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,o,'Pruebas','rep-v2@example.test');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(o,'AAA010101AAA',dia-30,'paused',true,'empresa','simulada',false,false);
 INSERT INTO public.facturapi_credenciales(organization_id,facturapi_org_id) VALUES(o,'org-qa')
  ON CONFLICT(organization_id) DO UPDATE SET facturapi_org_id='org-qa';
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
 VALUES(ct,o,'Cobros USD','Banco de prueba','USD',0,dia-60,true),
       (otra_cuenta,o,'Segunda cuenta USD','Banco de prueba','USD',0,dia-60,true);
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(dia-1,16,dia-2)
  ON CONFLICT(fecha) DO UPDATE SET usd_mxn=16,fecha_publicacion_usd=dia-2;
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
   metodo_pago,fecha_emision,fecha_vencimiento,estado,tipo_cambio,ambiente)
 VALUES(f,o,cliente,'Pruebas','QA-REP-USD',100,0,100,'USD','PPD',dia-1,dia+30,'Borrador',16,'live');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
 VALUES(f,o,'Flete',1,100,100,'USD');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=u,factura_xml_backup_path=o||'/emitidas/'||u||'.xml'
  WHERE id=f;
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(dia,17,dia-1)
  ON CONFLICT(fecha) DO UPDATE SET usd_mxn=17,fecha_publicacion_usd=dia-1;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor_,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 pago_:=(public.registrar_pago_factura_atomico(f,dia,100,'USD',16,100,'03','QA-REMESA','',0,ct,gen_random_uuid())->>'pago_id')::uuid;
 RESET ROLE;
 ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
 UPDATE public.pagos_factura SET tipo_cambio=1,diferencia_cambiaria_mxn=-1500 WHERE id=pago_;
 ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
 UPDATE public.pagos_factura SET estado_rep='Timbrado',uuid_rep=original_,ambiente='live',
   rep_xml_backup_path=xml_,facturapi_rep_id='rep-original',serie_rep='P',folio_rep=21 WHERE id=pago_ RETURNING * INTO STRICT p;
 SELECT id INTO STRICT mov FROM public.bbva_movimientos WHERE pago_factura_id=pago_;
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(ct,'qa-rep','test','test.csv',actor_);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
  saldo,archivo,huella,ocurrencia,autor,origen)
 VALUES(ev,o,ct,'USD',dia,'QA-REMESA','Cobro',100,100,'test.csv','test',1,actor_,'qa-rep');
 PERFORM public.banco_operar(ct,'confirmar',jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),
   'partidas',jsonb_build_array(jsonb_build_object('linea',ev,'movimiento',mov,'importe',100,
    'motivo','Soporte de laboratorio','version',(SELECT xmin::text FROM public.bbva_movimientos WHERE id=mov)))));
 SELECT id INTO STRICT aplica FROM public.banco_aplicaciones WHERE evidencia_id=ev;
 d:=public.rep_fuente_fiscal(o,pago_,original_);
 fiscal_:=jsonb_build_object('version',2,'versionFuente',d->'versionFuente','versionBanco',d->'versionBanco',
  'huellas',jsonb_build_object('factura',repeat('1',64),'original',repeat('2',64),'corte',repeat('3',64)),
  'evidencia',jsonb_build_object('pagosPrevios',0,'notasCredito',0,'numeroPagosPrevios',0),
  'calculo',jsonb_build_object('tipoCambio',17,'tipoCambioAnterior',16,'fuente','DOF · '||(dia-1),'fecha',dia,
   'iva',0,'ivaAnterior',0,'ivaMxn',0,'totalMxnAnterior',1600,'totalMxn',1700,'versionBanco',d->'versionBanco',
   'conciliado',true,'diferencias',jsonb_build_array('tipoCambio','totales'),'grupos','[]'::jsonb));
 IF public.lp_paridad_cobro(gen_random_uuid(),pago_) IS NOT NULL
  OR NOT public.lp_paridad_cobro(o,pago_) @> '{"estado":"falta_soporte","tcRep":null,"tcCobro":null}'
  THEN RAISE EXCEPTION 'Se inventó una tasa sin evidencia o fuera de empresa'; END IF;
 INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
   revision,actor,fiscal) VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,repeat('a',64),actor_,fiscal_)
   RETURNING id INTO intento;
 UPDATE public.sustituciones_rep SET fase='emitido',proveedor_nuevo='rep-nuevo',sustituto=nuevo,
   respaldo_nuevo=o||'/rep/'||upper(nuevo::text)||'.xml',folio=187,serie='P',timbrado=now() WHERE id=intento;
 UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now() WHERE id=intento;
 cobro:=public.lp_source(o,'receipt',pago_::text,dia-30);
 rep:=public.lp_source(o,'rep',pago_::text,dia-30);
 IF cobro->>'rate' IS NOT NULL OR rep->>'rate' IS NOT NULL OR cobro->>'issue' IS NULL OR rep->>'issue' IS NULL
    OR public.lp_paridad_cobro(o,pago_)->>'estado' IS DISTINCT FROM 'sustitucion_pendiente'
   THEN RAISE EXCEPTION 'No usar todavía el sustituto ni el DOF del timbre: % %',cobro,rep; END IF;
 BEGIN
   UPDATE public.sustituciones_rep SET fase='finalizada',acuse='ajeno.xml',cerrado=now() WHERE id=intento;
   IF public.lp_paridad_cobro(o,pago_)->>'tcRep' IS NOT NULL THEN RAISE EXCEPTION 'Acuse ajeno'; END IF;
   RAISE SQLSTATE 'Z0001';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL; END;
 UPDATE public.sustituciones_rep SET fase='finalizada',acuse=o||'/rep/'||upper(original_::text)||'-acuse.xml',
   cerrado=now() WHERE id=intento;
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(public.lp_day(now()),21,public.lp_day(now())-1)
  ON CONFLICT(fecha) DO UPDATE SET usd_mxn=21;
 SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) INTO antes FROM public.lp_outbox q WHERE org=o;
 cobro:=public.lp_source(o,'receipt',pago_::text,dia-30);
 rep:=public.lp_source(o,'rep',pago_::text,dia-30);
 IF NOT public.lp_paridad_cobro(o,pago_) @> '{"estado":"listo","tcRep":17,"tcCobro":17,"origenCobro":"rep_sustituto"}'
   OR NOT cobro @> jsonb_build_object('state','active','rate',17,'date',dia,'amount',100,'fx',100)
   OR NOT rep @> jsonb_build_object('state','active','rate',17,'date',public.lp_day(now()),'paymentOn',dia)
   OR rep->>'issue' IS NOT NULL OR cobro->>'issue' IS NOT NULL
   OR (rep->>'uuid')::uuid IS DISTINCT FROM nuevo
   THEN RAISE EXCEPTION 'No corresponde al canje documentado: % % %',public.lp_paridad_cobro(o,pago_),cobro,rep; END IF;
 IF (SELECT tipo_cambio FROM public.pagos_factura WHERE id=pago_) IS DISTINCT FROM 1
   OR (SELECT state FROM public.lp_connections WHERE org=o) IS DISTINCT FROM 'paused'
   OR (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM public.lp_outbox q WHERE org=o) IS DISTINCT FROM antes
   THEN RAISE EXCEPTION 'La lectura alteró el cobro, la pausa o la cola'; END IF;
 PERFORM public.banco_operar(ct,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',
   jsonb_build_array(jsonb_build_object('vinculo',aplica,'motivo','Revertir en la prueba'))));
 IF NOT public.lp_paridad_cobro(o,pago_) @> '{"estado":"falta_soporte","tcRep":17,"tcCobro":null}'
   OR public.lp_source(o,'receipt',pago_::text,dia-30)->>'rate' IS NOT NULL
   THEN RAISE EXCEPTION 'Se reutilizó conciliación revertida'; END IF;
END $test$;
ROLLBACK;
