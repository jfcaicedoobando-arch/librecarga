-- Folios homónimos, varias aplicaciones y más de tres documentos de una misma remesa.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
  tenant uuid:=gen_random_uuid(); category uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  supplier uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); invoice uuid; fiscal uuid;
  payment uuid; payments uuid[]:='{}'; nominal numeric; day0 date:='2026-11-25'; cutoff date:='2026-11-01';
  actor_ uuid:=gen_random_uuid(); ev uuid:=gen_random_uuid(); mid uuid; a uuid; item public.banco_evidencias;
  doc_ jsonb; page_ jsonb; other_ jsonb; group_ uuid:=gen_random_uuid();
  client_ uuid:=gen_random_uuid(); balance_ record; rep_sin_cuenta uuid:=gen_random_uuid();
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Pruebas lote REP');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor_,actor_||'@example.test','{"skip_auto_org":true}');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(category,tenant,'Flete');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,tenant,'Cuenta de prueba','BBVA','MXN',200,cutoff-1);
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
    VALUES(supplier,tenant,'Naviera REP','Logistico','Naviera','Nacional');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(tenant,'BBB010101BBB',cutoff,'paused');
  -- El saldo presentado al operador no debe inventar deuda al liquidar en otra moneda.
  -- La valuación original sigue disponible en la función contable, incluso tras la consulta.
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(client_,tenant,'Cliente QA','saldo@example.test');
  FOR balance_ IN SELECT * FROM (VALUES
    (2499.99,25, 0.0004,0.00), (2500.01,25,-0.0004,0.00),
    (1999.90,20, 0.0050,0.0050), (1999.80,20,0.0100,0.0100), (1999.55,20,0.0225,0.0225)
  ) AS casos(mxn,tc,exacto,esperado) LOOP
    invoice:=gen_random_uuid(); fiscal:=gen_random_uuid();
    INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd)
      VALUES(day0-1,balance_.tc,day0-2) ON CONFLICT(fecha) DO UPDATE SET usd_mxn=EXCLUDED.usd_mxn;
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,
      moneda,tipo_cambio,metodo_pago,fecha_emision,fecha_vencimiento,estado,uuid_fiscal)
      VALUES(invoice,tenant,client_,'Cliente QA','SALDO-'||balance_.mxn,100,0,100,
        'USD',balance_.tc,'PPD',day0-1,day0+30,'Emitida',fiscal);
    INSERT INTO public.pagos_factura(factura_id,organization_id,fecha_pago,monto,moneda,tipo_cambio,
      monto_aplicado_factura,forma_pago,referencia)
      VALUES(invoice,tenant,day0,balance_.mxn,'MXN',balance_.tc,100-balance_.exacto,'03','QA-SALDO');
    doc_:=public._mcp_documentos(tenant,jsonb_build_object('uuid',fiscal,'cuenta',bank))#>'{documentos,0}';
    IF public._saldo_factura_calc(invoice) IS DISTINCT FROM balance_.exacto
      OR (doc_->>'saldo')::numeric IS DISTINCT FROM balance_.esperado
      OR (doc_->>'saldoDecimal')::numeric IS DISTINCT FROM balance_.esperado
      OR (balance_.esperado=0 AND (doc_->>'estado' IS DISTINCT FROM 'Pagada'
        OR doc_->>'saldoDecimal' IS DISTINCT FROM '0.00'))
      THEN RAISE EXCEPTION 'El saldo de la factura no coincide para % MXN: %',balance_.mxn,doc_; END IF;
  END LOOP;
  -- La cuenta es opcional al registrar un cobro. Su REP directo sigue siendo localizable.
  UPDATE public.pagos_factura SET estado_rep='Timbrado',uuid_rep=rep_sin_cuenta
    WHERE factura_id=invoice AND organization_id=tenant AND cuenta_bancaria_id IS NULL;
  page_:=public._mcp_documentos(tenant,jsonb_build_object('uuid',rep_sin_cuenta,'cuenta',bank));
  IF page_->>'total' IS DISTINCT FROM '1' OR page_#>'{documentos,0}' IS DISTINCT FROM doc_
    THEN RAISE EXCEPTION 'No localizó por UUID el cobro sin cuenta bancaria'; END IF;
  INSERT INTO public.pagos_proveedor_lote(id,organization_id,proveedor_id,moneda,monto_total,cuenta_bancaria_id,fecha_pago,referencia)
    VALUES(batch,tenant,supplier,'MXN',116,bank,day0,'TP-1');
  FOR i IN 1..25 LOOP
    IF i>4 THEN
      supplier:=gen_random_uuid();
      INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
        VALUES(supplier,tenant,'Proveedor QA '||i,'Logistico','Naviera','Nacional');
    END IF;
    nominal:=29; invoice:=gen_random_uuid(); fiscal:=gen_random_uuid();
    INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,rfc_proveedor)
      VALUES(invoice,tenant,supplier,category,CASE WHEN i>4 THEN 'QA-HOMONIMO' ELSE 'LOTE-'||i END,'MXN',round(nominal/1.16,2),nominal-round(nominal/1.16,2),
        nominal,'Vigente','aprobada',day0-i,fiscal,tenant||'/cfdi/'||invoice||'/'||fiscal||'.xml','AAA010101AAA');
    IF i>4 THEN CONTINUE; END IF;
    INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
      monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia,lote_id)
      VALUES(tenant,invoice,day0,nominal,'MXN',1,nominal,'Transferencia',bank,'TP-1',batch) RETURNING id INTO payment;
    payments:=array_append(payments,payment);

  END LOOP;
  doc_:=jsonb_build_object('cuenta',bank,'folio','QA-HOMONIMO');
  page_:=public._mcp_documentos(tenant,doc_);
  other_:=public._mcp_documentos(tenant,doc_||'{"pagina":1}');
  IF page_->>'total' IS DISTINCT FROM '21' OR page_->>'siguientePagina' IS DISTINCT FROM '1'
    OR page_->>'ambiguo' IS DISTINCT FROM 'true' OR jsonb_array_length(page_->'documentos')<>20
    OR other_->>'siguientePagina' IS NOT NULL OR jsonb_array_length(other_->'documentos')<>1
    OR EXISTS(SELECT FROM jsonb_array_elements(page_->'documentos') e WHERE e->>'id'=other_#>>'{documentos,0,id}')
    THEN RAISE EXCEPTION 'Faltan resultados o se repiten folios'; END IF;
  INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(bank,'prueba','ABC','prueba.pdf',actor_);
  INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,archivo,huella,ocurrencia,autor,origen)
    VALUES(ev,tenant,bank,'MXN',day0,'REF','Resumen',-120,'prueba.pdf','prueba',1,actor_,'prueba') RETURNING * INTO item;
  FOR i IN 1..5 LOOP
    mid:=gen_random_uuid(); a:=CASE WHEN i=5 THEN group_ ELSE gen_random_uuid() END;
    INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por,pago_proveedor_lote_id)
      VALUES(mid,tenant,bank,day0,'REF','Egreso',0,CASE WHEN i=5 THEN 116 ELSE 1 END,mid::text,actor_,CASE WHEN i=5 THEN batch END);
    INSERT INTO public.banco_aplicaciones(id,evidencia_id,movimiento_id,importe,motivo,autor,solicitud,creado)
      VALUES(a,ev,mid,CASE WHEN i=5 THEN 116 ELSE 1 END,'Aplicado',actor_,gen_random_uuid(),now()+i*interval '1 second');
  END LOOP;
  page_:=public._mcp_linea_pagina(item,0,0,NULL);
  other_:=public._mcp_linea_pagina(item,0,1,group_);
  IF page_->>'siguienteHistorial' IS DISTINCT FROM '1'
    OR page_#>>'{historial,0,siguienteDocumentos}' IS DISTINCT FROM '1'
    OR jsonb_array_length(page_#>'{historial,0,documentos}') IS DISTINCT FROM 3
    OR jsonb_array_length(other_#>'{historial,0,documentos}') IS DISTINCT FROM 1
    OR EXISTS(SELECT FROM jsonb_array_elements(page_#>'{historial,0,documentos}') d
      WHERE d->>'pago'=other_#>>'{historial,0,documentos,0,pago}')
    OR jsonb_array_length(public._mcp_linea_pagina(item,1,0,NULL)->'historial')<>1
    THEN RAISE EXCEPTION 'Paginación de eventos y documentos'; END IF;
  page_:=public._mcp_envios(tenant,jsonb_build_object('inicio',day0-30,'fin',day0));
  IF page_->>'estado'<>'paused' OR jsonb_array_length(page_->'eventos')=0 OR page_::text LIKE '%/cfdi/%'
    OR EXISTS(SELECT FROM public.lp_outbox WHERE org=tenant AND attempts>0) THEN RAISE EXCEPTION 'Cola en pausa %',page_; END IF;
END $test$;
ROLLBACK;
