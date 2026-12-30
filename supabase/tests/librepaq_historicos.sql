-- El laboratorio ejecuta esta prueba en una transacción desechable.
BEGIN;
DO $checks$
DECLARE
 tenant uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); stop_day date:='2026-01-15'; jan date:='2026-01-01'; feb date:='2026-02-01';
 bank_a uuid:=gen_random_uuid(); bank_b uuid:=gen_random_uuid(); bank_c uuid:=gen_random_uuid();
  result jsonb; before_count integer; before_rev bigint; event_id uuid; operator_id uuid:=gen_random_uuid();
  client uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid();
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Puente QA histórico'),(other,'Puente QA otro');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank_a,tenant,'Anterior','BBVA','MXN',200,'2025-11-29'),
          (bank_b,tenant,'Sobregiro','BBVA','MXN',-230,'2026-02-15'),
          (bank_c,tenant,'Futura','BBVA','MXN',120,'2027-01-01'),
          (gen_random_uuid(),other,'Otra empresa','BBVA','MXN',300,'2026-01-15');
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state) VALUES
    (tenant,'puente-historia','AAA010101AAA',stop_day,'paused'),
    (other,'puente-contraste','BBB010101BBB',stop_day,'paused');

  IF has_function_privilege('anon','public.lp_history_preview(uuid,date,date)','execute')
      OR has_function_privilege('authenticated','public.lp_history_preview(uuid,date,date)','execute')
      OR has_function_privilege('authenticated','public.lp_prepare_history(uuid,date,date,date,uuid)','execute')
      OR has_function_privilege('service_role','public.lp_history_plan(uuid,date,date)','execute')
      OR NOT has_function_privilege('service_role','public.lp_history_preview(uuid,date,date)','execute')
      OR NOT has_function_privilege('service_role','public.lp_prepare_history(uuid,date,date,date,uuid)','execute')
      OR (SELECT provolatile FROM pg_proc WHERE oid='public.lp_history_preview(uuid,date,date)'::regprocedure)<>'s'
    THEN RAISE EXCEPTION 'Permisos del lote o lectura no estable'; END IF;
  BEGIN
    PERFORM public.lp_history_preview(tenant,stop_day,jan-1);
    RAISE EXCEPTION 'Día a mitad de mes aceptado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_history_preview(tenant,stop_day,'2025-12-01');
    RAISE EXCEPTION 'Mes previo al corte aceptado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_history_preview(tenant,jan,jan);
    RAISE EXCEPTION 'Corte no confirmado aceptado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  -- La cuenta previa pertenece al mes del corte. La otra empresa nunca entra al lote.
  SELECT count(*) INTO before_count FROM public.lp_history WHERE org=tenant;
  SELECT revision INTO before_rev FROM public.lp_connections WHERE org=tenant;
  result:=public.lp_history_preview(tenant,stop_day,jan);
  IF NOT result @> '{"total":1,"ready":1,"review":0,"openings":1,"newEvents":1,"deferred":0,"kinds":[{"kind":"receipt","total":1}]}'
     OR result ? '_selected' OR EXISTS(SELECT FROM public.lp_outbox WHERE org=tenant)
     OR before_count<>(SELECT count(*) FROM public.lp_history WHERE org=tenant)
     OR before_rev<>(SELECT revision FROM public.lp_connections WHERE org=tenant)
    THEN RAISE EXCEPTION 'Vista previa incorrecta o con efectos laterales %',result; END IF;
  IF public.lp_prepare_history(tenant,stop_day,jan,NULL,operator_id)<>result THEN
    RAISE EXCEPTION 'La preparación no coincide con el plan'; END IF;
  IF NOT EXISTS(SELECT FROM public.lp_history WHERE org=tenant AND actor=operator_id
      AND action='history_month' AND reason='2026-01-01') THEN RAISE EXCEPTION 'Preparación sin actor'; END IF;
  IF NOT EXISTS(SELECT FROM public.lp_connections WHERE org=tenant AND history_month=jan AND revision=before_rev+1) THEN
    RAISE EXCEPTION 'La preparación no marcó la revisión'; END IF;
  BEGIN
    PERFORM public.lp_prepare_history(tenant,stop_day,NULL,NULL);
    RAISE EXCEPTION 'Se liberó el lote sin confirmar el mes anterior';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_seed(tenant,stop_day);
    RAISE EXCEPTION 'La semilla anterior liberó el lote';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  result:=public.lp_prepare_history(tenant,stop_day,jan,jan);
  IF NOT result @> '{"queued":1,"newEvents":0}' OR (SELECT count(*) FROM public.lp_outbox WHERE org=tenant)<>1
    THEN RAISE EXCEPTION 'Se duplicó la apertura histórica %',result; END IF;
  -- Una revinculación vuelve a crear la cola completa. No debe saltarse el lote al reanudar.
  UPDATE public.lp_connections SET state='revoked' WHERE org=tenant;
  UPDATE public.lp_connections SET state='connecting' WHERE org=tenant;
  UPDATE public.lp_connections SET state='paused' WHERE org=tenant;
  result:=public.lp_prepare_history(tenant,stop_day,feb,jan);
  IF NOT result @> '{"total":1,"queued":1,"newEvents":0,"deferred":2,"kinds":[{"kind":"payment","total":1}]}'
    THEN RAISE EXCEPTION 'Los pendientes al revincular se duplicaron o perdieron %',result; END IF;
  UPDATE public.lp_connections SET state='active' WHERE org=tenant;
  BEGIN
    PERFORM public.lp_prepare_history(tenant,stop_day,jan,feb);
    RAISE EXCEPTION 'Cambió el lote sin pausa';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  SELECT id INTO STRICT event_id FROM public.lp_claim(tenant);
  IF NOT EXISTS(SELECT FROM public.lp_outbox WHERE id=event_id AND source='opening:'||bank_b AND kind='payment')
    THEN RAISE EXCEPTION 'Se reclamó una fila fuera de febrero'; END IF;
  BEGIN
    UPDATE public.lp_outbox SET payload='{"date":"2027-01-01","state":"active"}' WHERE id=event_id;
    RAISE EXCEPTION 'La fecha de entrega cambió después de tomar la fila';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  UPDATE public.lp_outbox SET payload=public.lp_source(tenant,kind,source,stop_day) WHERE id=event_id;
  UPDATE public.lp_outbox SET status='retry',next_attempt=now() WHERE id=event_id;
  UPDATE public.lp_connections SET state='paused' WHERE org=tenant;
  PERFORM public.lp_prepare_history(tenant,stop_day,jan,feb);
  UPDATE public.lp_connections SET state='active' WHERE org=tenant;
  SELECT id INTO STRICT event_id FROM public.lp_claim(tenant);
  IF NOT EXISTS(SELECT FROM public.lp_outbox WHERE id=event_id AND source='opening:'||bank_a AND kind='receipt')
    THEN RAISE EXCEPTION 'Se envió el reintento de febrero en enero'; END IF;
  UPDATE public.lp_outbox SET payload=public.lp_source(tenant,kind,source,stop_day),status='approved' WHERE id=event_id;
  UPDATE public.lp_connections SET state='paused' WHERE org=tenant;
  result:=public.lp_prepare_history(tenant,stop_day,jan,jan);
  IF NOT result @> '{"unchanged":1,"newEvents":0,"deferred":2}' THEN
    RAISE EXCEPTION 'Se repitió una apertura aprobada %',result; END IF;
  PERFORM public.lp_prepare_history(tenant,stop_day,feb,jan);
  UPDATE public.lp_connections SET state='active' WHERE org=tenant;
  IF (SELECT count(*) FROM public.lp_claim(tenant) WHERE source='opening:'||bank_b AND attempts=2)<>1 THEN
    RAISE EXCEPTION 'Se perdió el reintento pendiente'; END IF;
  UPDATE public.lp_connections SET state='paused' WHERE org=tenant;
  -- Una factura en cartera anterior al corte debe mostrarse una vez y conservar el diagnóstico.
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(client,tenant,'Cliente QA','puente@example.test');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,tenant,client,'DEMO-2026-718562','Marítimo','Importación','Confirmado',20);
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
      moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(sale,tenant,client,'Cliente QA','LP-HIS-01',ship,stop_day-20,stop_day+30,'MXN',100,16,116,'Borrador','PPD');
  INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(sale,tenant,ship,'Flete',1,100,100,'MXN');
  UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=sale;
  result:=public.lp_history_preview(tenant,stop_day,jan);
  IF NOT result @> '{"total":2,"review":1,"openings":2,"issues":[{"issue":"Falta la referencia del XML para cotejo","total":1}]}'
    THEN RAISE EXCEPTION 'Falta la apertura de cartera o el diagnóstico de soporte %',result; END IF;
  IF public.lp_history_month(stop_day,'{"date":"2026-01-21","cancelledOn":"2026-02-26","state":"cancelled"}')<>feb
    OR public.lp_history_month(stop_day,'{"date":"2026-12-11","reclassifiedOn":"2027-01-03","state":"active"}')<>'2027-01-01'
    THEN RAISE EXCEPTION 'La baja o reclasificación se adelantó al documento'; END IF;
  result:=public.lp_prepare_history(tenant,stop_day,NULL,feb,operator_id);
  IF NOT EXISTS(SELECT FROM public.lp_history WHERE org=tenant AND actor=operator_id
      AND action='history_all' AND reason IS NULL) THEN RAISE EXCEPTION 'Liberación sin actor'; END IF;
  IF NOT result @> '{"count":4}' OR EXISTS(SELECT FROM public.lp_connections WHERE org=tenant AND history_month IS NOT NULL)
    THEN RAISE EXCEPTION 'No se liberó el lote explícitamente %',result; END IF;
  UPDATE public.lp_connections SET state='active' WHERE org=tenant;
  IF NOT EXISTS(SELECT FROM public.lp_claim(tenant) WHERE source='opening:'||bank_c)
      OR EXISTS(SELECT FROM public.lp_outbox WHERE org=other)
    THEN RAISE EXCEPTION 'Se perdió un movimiento de 2027 o se alteró otra empresa'; END IF;
  -- Un REP de febrero por el cobro de enero sólo corresponde al primer lote.
  UPDATE public.lp_connections SET state='paused' WHERE org=tenant;
  INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
      monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    VALUES(pay,tenant,sale,'2026-01-29',40,'MXN',1,40,'Transferencia',bank_a);
  UPDATE public.pagos_factura SET estado_rep='Timbrado',serie_rep='R',folio_rep=1,uuid_rep=gen_random_uuid()::text,
      timbrado_rep_en='2026-02-04 12:00:00-06' WHERE id=pay;
  result:=public.lp_history_preview(tenant,stop_day,jan);
  IF NOT result @> '{"kinds":[{"kind":"rep","total":1}]}'
      OR public.lp_history_preview(tenant,stop_day,feb) @> '{"kinds":[{"kind":"rep"}]}'
      OR NOT public.lp_source(tenant,'rep',pay::text,stop_day) @> '{"date":"2026-02-04","paymentOn":"2026-01-29"}'
    THEN RAISE EXCEPTION 'REP duplicado, perdido o agrupado por timbre %',result; END IF;
  PERFORM public.lp_prepare_history(tenant,stop_day,jan,NULL);
  UPDATE public.lp_connections SET state='active' WHERE org=tenant;
  IF NOT EXISTS(SELECT FROM public.lp_claim(tenant) WHERE kind='rep' AND source=pay::text) THEN
    RAISE EXCEPTION 'El REP tardío no salió en el lote del cobro'; END IF;
END $checks$;

-- El proveedor puede estar catalogado como extranjero y emitir CFDI.
DO $foreign$
DECLARE
  tenant uuid:=gen_random_uuid(); vendor uuid:=gen_random_uuid(); category uuid:=gen_random_uuid();
  buy uuid:=gen_random_uuid(); credit uuid:=gen_random_uuid(); pdf_only uuid:=gen_random_uuid();
  doc_uuid uuid:=gen_random_uuid(); nc_uuid uuid:=gen_random_uuid();
  cutoff date:='2026-01-01'; value jsonb; old_source jsonb; preview jsonb;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Compra y nota con CFDI');
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor,pais)
    VALUES(vendor,tenant,'Naviera exterior QA','Logistico','Naviera','Extranjero','Estados Unidos');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(category,tenant,'Flete');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,archivo_pdf_url,rfc_proveedor)
    VALUES(buy,tenant,vendor,category,'LP-EXT-CFDI','MXN',100,16,116,'Vigente','aprobada',cutoff,
        doc_uuid,'qa.xml','qa.pdf','AAA010101AAA'),
      (pdf_only,tenant,vendor,category,'LP-EXT-PDF','MXN',200,0,200,'Vigente','aprobada',cutoff,
        NULL,NULL,'original.pdf','XEXX010101000');
  INSERT INTO public.proveedor_notas_credito(id,organization_id,proveedor_factura_id,fecha,folio_nc,
      monto,subtotal,moneda,estado,uuid_fiscal,archivo_xml_url,archivo_pdf_url)
    VALUES(credit,tenant,buy,cutoff+1,'LP-NC-CFDI',11.60,10,'MXN','Borrador',nc_uuid,'nc.xml','nc.pdf');
  UPDATE public.proveedor_notas_credito SET estado='Aprobada' WHERE id=credit;
  UPDATE public.proveedor_notas_credito SET estado='Aplicada' WHERE id=credit;
  INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(tenant,'BBB010101BBB',cutoff,'paused');
  value:=public.lp_source(tenant,'purchase',buy::text,cutoff);
  IF NOT value @> '{"foreign":false,"_xml":"qa.xml"}' OR value ? '_pdf' OR lower(value->>'uuid') IS DISTINCT FROM doc_uuid::text
    THEN RAISE EXCEPTION 'Se tomó la ruta PDF para una compra con CFDI %',value; END IF;
  old_source:=value||'{"foreign":true,"_pdf":"qa.pdf"}';
  INSERT INTO public.lp_outbox(org,kind,source,payload,status,source_digest)
    VALUES(tenant,'purchase',buy::text,old_source-'_xml'-'_pdf','failed',public.lp_source_digest(old_source));
  value:=public.lp_source(tenant,'purchase_credit',credit::text,cutoff);
  IF NOT value @> '{"foreign":false,"_xml":"nc.xml"}' OR value ? '_pdf' OR lower(value->>'relatedUuid') IS DISTINCT FROM doc_uuid::text
    THEN RAISE EXCEPTION 'La nota perdió su XML o vínculo %',value; END IF;
  IF NOT public.lp_source(tenant,'purchase',pdf_only::text,cutoff) @> '{"foreign":true,"_pdf":"original.pdf"}'
    THEN RAISE EXCEPTION 'Se perdió la ruta del original sin CFDI'; END IF;
  preview:=public.lp_prepare_history(tenant,cutoff,cutoff,NULL);
  IF NOT preview @> '{"newEvents":3}' OR NOT public.lp_prepare_history(tenant,cutoff,cutoff,cutoff) @> '{"newEvents":0}'
    THEN RAISE EXCEPTION 'No se releyó una única vez la versión fiscal %',preview; END IF;
  IF (SELECT count(*) FROM public.lp_outbox WHERE org=tenant AND source=buy::text)<>2
    OR NOT EXISTS(SELECT FROM public.lp_outbox WHERE org=tenant AND source=buy::text
      AND status='failed' AND source_digest=public.lp_source_digest(old_source))
    THEN RAISE EXCEPTION 'Se reescribió o duplicó la entrega anterior'; END IF;
  UPDATE public.proveedor_notas_credito SET estado='Cancelada',uuid_estatus_sat='Cancelado' WHERE id=credit;
  value:=public.lp_source(tenant,'purchase_credit',credit::text,cutoff);
  IF NOT value @> '{"state":"cancelled","foreign":false,"fiscalCancellationConfirmed":true}'
    THEN RAISE EXCEPTION 'No se comprobó la baja fiscal de la nota %',value; END IF;
  buy:=gen_random_uuid();
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,fecha_cancelacion,uuid_estatus_sat)
    VALUES(buy,tenant,vendor,category,'LP-EXT-BAJA','MXN',100,16,116,'Cancelada','aprobada',cutoff,
      gen_random_uuid()::text,now(),'Cancelado');
  value:=public.lp_source(tenant,'purchase',buy::text,cutoff);
  IF NOT value @> '{"state":"cancelled","foreign":false,"fiscalCancellationConfirmed":true}'
    THEN RAISE EXCEPTION 'No se comprobó la baja de la factura %',value; END IF;
END $foreign$;

-- Las tres tandas del minuto y el resto deben ser disjuntos.
DO $batch$
DECLARE
  tenant uuid:=gen_random_uuid();
  claimed integer;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Puente QA cadencia');
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state)
    VALUES(tenant,'puente-cadencia','AAA010101AAA','2026-01-01','active');
  INSERT INTO public.lp_outbox(org,kind,source)
    SELECT tenant,'sale',gen_random_uuid()::text FROM generate_series(1,61);
  SELECT count(*) INTO claimed FROM public.lp_claim(tenant);
  IF claimed<>20 OR (SELECT count(*) FROM public.lp_outbox
      WHERE org=tenant AND status='sending' AND attempts=1 AND next_attempt=now()+interval '3 minutes')<>20
    OR (SELECT status FROM public.lp_outbox WHERE org=tenant ORDER BY version DESC LIMIT 1)<>'queued'
  THEN RAISE EXCEPTION 'Lote, orden o reserva de librepaq-sync incorrectos'; END IF;
  UPDATE public.lp_connections SET suspended=true WHERE org=tenant;
  IF EXISTS (SELECT FROM public.lp_claim(tenant)) THEN RAISE EXCEPTION 'Ignoró la suspensión'; END IF;
  UPDATE public.lp_connections SET suspended=false WHERE org=tenant;
  FOR cycle IN 2..3 LOOP
    SELECT count(*) INTO claimed FROM public.lp_claim(tenant);
    IF claimed<>20 OR (SELECT count(*) FROM public.lp_outbox
        WHERE org=tenant AND status='sending' AND attempts=1)<>20*cycle
    THEN RAISE EXCEPTION 'Tanda % equivocada o repetida',cycle; END IF;
  END LOOP;
  SELECT count(*) INTO claimed FROM public.lp_claim(tenant);
  IF claimed<>1 OR EXISTS (SELECT FROM public.lp_outbox WHERE org=tenant AND attempts<>1)
    THEN RAISE EXCEPTION 'La última toma perdió o repitió un aviso'; END IF;
END $batch$;
ROLLBACK;
