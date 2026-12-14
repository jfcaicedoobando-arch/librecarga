-- El pago en lote no sustituye las alternativas individuales del REP.
BEGIN;
DO $test$
DECLARE
  tenant uuid:=gen_random_uuid(); category uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  supplier uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); invoice uuid; fiscal uuid;
  payment uuid; payments uuid[]:='{}'; nominal numeric; day0 date:='2026-11-25'; cutoff date:='2026-11-01';
  first_rep jsonb; second_rep jsonb; wire jsonb;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Pruebas lote REP');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(category,tenant,'Flete');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,tenant,'Cuenta de prueba','BBVA','MXN',200,cutoff-1);
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
    VALUES(supplier,tenant,'Naviera REP','Logistico','Naviera','Nacional');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(tenant,'BBB010101BBB',cutoff,'paused');
  INSERT INTO public.pagos_proveedor_lote(id,organization_id,proveedor_id,moneda,monto_total,cuenta_bancaria_id,fecha_pago,referencia)
    VALUES(batch,tenant,supplier,'MXN',116,bank,day0,'TP-1');
  FOR i IN 1..2 LOOP
    nominal:=CASE WHEN i=1 THEN 80 ELSE 36 END; invoice:=gen_random_uuid(); fiscal:=gen_random_uuid();
    INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,rfc_proveedor)
      VALUES(invoice,tenant,supplier,category,'LP-REP-'||i,'MXN',round(nominal/1.16,2),nominal-round(nominal/1.16,2),
        nominal,'Vigente','aprobada',day0-1,fiscal,tenant||'/cfdi/'||invoice||'/'||fiscal||'.xml','AAA010101AAA');
    INSERT INTO public.pagos_proveedor(organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
      monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia,lote_id)
      VALUES(tenant,invoice,day0,nominal,'MXN',1,nominal,'Transferencia',bank,'TP-1',batch) RETURNING id INTO payment;
    payments:=array_append(payments,payment);
    IF i=1 AND public.lp_source(tenant,'rep','supplier:'||payment,cutoff) ? 'supplierBatch'
       THEN RAISE EXCEPTION 'Lote sin completar elegible'; END IF;
  END LOOP;
  first_rep:=public.lp_source(tenant,'rep','supplier:'||payments[1],cutoff);
  second_rep:=public.lp_source(tenant,'rep','supplier:'||payments[2],cutoff);
  wire:=public.lp_source(tenant,'payment','lot:'||batch,cutoff);
  IF first_rep->'supplierBatch' IS DISTINCT FROM second_rep->'supplierBatch'
    OR first_rep#>>'{supplierBatch,id}' IS DISTINCT FROM batch::text
    OR jsonb_array_length(first_rep#>'{supplierBatch,applications}') IS DISTINCT FROM 2
    OR (first_rep->>'amount')::numeric<>80 OR (second_rep->>'amount')::numeric<>36
    OR (wire->>'amount')::numeric<>116 OR jsonb_array_length(wire->'applications')<>2
    OR NOT EXISTS(SELECT FROM jsonb_array_elements(first_rep#>'{supplierBatch,applications}') a
      WHERE a->>'id'=payments[1]::text AND a->>'uuid'=first_rep->>'relatedUuid' AND (a->>'amount')::numeric=80)
    OR (SELECT count(*) FROM public.lp_outbox q WHERE q.org=tenant AND q.kind='rep' AND q.status='queued')<>2
    OR (SELECT count(*) FROM public.lp_outbox q WHERE q.org=tenant AND q.kind='payment' AND q.status='queued')<>1
    OR public.lp_source(gen_random_uuid(),'rep','supplier:'||payments[1],cutoff) ? 'supplierBatch'
    THEN RAISE EXCEPTION 'No se preservaron las dos aplicaciones con un solo banco'; END IF;
END $test$;
ROLLBACK;
