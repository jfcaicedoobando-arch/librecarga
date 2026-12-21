-- Synthetic relations. Only the masked ID, date, amount, denomination and reported state are projected.
BEGIN;
SET LOCAL ROLE postgres;
SET LOCAL statement_timeout='120s';
CREATE TEMP TABLE source AS SELECT * FROM jsonb_to_recordset(MASKED_INPUT)
  x(id uuid,kind text,d date,cur text,a numeric,state text);
CREATE TEMP TABLE result AS SELECT id, kind, state, NULL::jsonb AS data FROM source;
DO $test$
DECLARE
  org uuid:=gen_random_uuid(); client uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
  vendor uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  sale uuid:=gen_random_uuid(); cutoff date:='2026-01-01';
  inspection jsonb; draft uuid:=gen_random_uuid(); other_org uuid:=gen_random_uuid(); queued int;
BEGIN
  INSERT INTO organizations(id,nombre) VALUES(org,'Revisión local');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
  INSERT INTO organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES(client,org,'Cliente local','qa@example.test');
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo) VALUES(vendor,org,'Proveedor local','Logistico','Naviera');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,org,client,'DEMO-2026-748902','Marítimo','Importación','Confirmado',18.5);
  INSERT INTO conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen,created_at)
    SELECT id,org,ship,vendor,'Costo local',a,cur::public.moneda,'manual',d+time '15:00'
    FROM source WHERE kind='accrual_cost';
  INSERT INTO conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,created_at)
    SELECT id,org,ship,'Servicio local',1,a,a,cur::public.moneda,d+time '15:00'
    FROM source WHERE kind='accrual_income';
  UPDATE conceptos_venta SET estado_facturacion='facturado' WHERE organization_id=org
    AND id IN (SELECT id FROM source WHERE state='pending');

  -- Commission distribution is a control, never an inference from supplier or bank charges.
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,org,'Banco local','BBVA','MXN',50,cutoff-30);
  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(sale,org,client,'Cliente local','TEST-DEV',ship,cutoff+40,cutoff+70,'MXN',9700,0,9700,'Borrador','PPD');
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(sale,org,ship,'Prueba',1,9700,9700,'MXN');
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=sale;
  INSERT INTO pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    SELECT org,sale,cutoff+40+i,100,'MXN',1,100,'Transferencia',bank FROM generate_series(1,97) i;
  INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,embarque_id,vendedora_id,comision_mxn,created_at)
    SELECT org,id,sale,ship,actor,CASE fecha_pago-cutoff WHEN 41 THEN 5 WHEN 42 THEN 7 ELSE 0 END,fecha_pago+time '15:00'
    FROM pagos_factura WHERE factura_id=sale ON CONFLICT(pago_factura_id) DO UPDATE
      SET vendedora_id=actor,embarque_id=ship,comision_mxn=excluded.comision_mxn,created_at=excluded.created_at;
  INSERT INTO result(id,kind,state)
    SELECT id,'commission',CASE WHEN comision_mxn=0 THEN 'excluded' ELSE 'active' END
    FROM comisiones_devengadas WHERE organization_id=org;
  UPDATE result SET data=lp_source(org,kind,id::text,cutoff);
  -- Compare the actual annual seed with a point lookup, including the omission of zero anchors.
  IF EXISTS (SELECT FROM (SELECT kind,id::text AS ref,data FROM result WHERE state<>'excluded') expected
    FULL JOIN (SELECT kind,source AS ref,doc FROM lp_history_sources(org,cutoff,NULL)
      WHERE kind IN ('accrual_cost','accrual_income','commission')) actual USING(kind,ref)
    WHERE actual.doc IS DISTINCT FROM expected.data OR expected.data IS NULL) THEN
    RAISE EXCEPTION 'Annual source set is different from the projected events';
  END IF;
  IF (SELECT count(*) FROM result WHERE kind='commission')<>97 OR
    EXISTS(SELECT FROM result WHERE data->>'state' IS DISTINCT FROM state) THEN
    RAISE EXCEPTION 'Unexpected states: %',(SELECT jsonb_agg(t) FROM (SELECT kind,state,data->>'state',data->>'issue' AS issue,count(*)
      FROM result WHERE data->>'state' IS DISTINCT FROM state GROUP BY 1,2,3,4) t);
  END IF;
  IF EXISTS (SELECT FROM result r JOIN source s USING(id)
    WHERE (r.data->>'amount')::numeric IS DISTINCT FROM round(s.a,2) OR r.data->>'currency' IS DISTINCT FROM s.cur
      OR r.data->>'support' IS DISTINCT FROM s.id::text OR (r.data->>'date')::date IS DISTINCT FROM s.d
      OR (r.state='active' AND (r.data#>>'{allocations,0,amount}')::numeric IS DISTINCT FROM round(s.a,2))) THEN
    RAISE EXCEPTION 'Amount, allocation, support or date changed';
  END IF;
  IF has_function_privilege('authenticated','public.lp_origin_inspection(uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('anon','public.lp_origin_inspection(uuid,text,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'Client can call private inspection directly';
  END IF;
  INSERT INTO lp_connections(org,company,rfc,cutoff,state) VALUES(org,'local-test','AAA010101AA1',cutoff,'paused');
  inspection:=public.lp_origin_inspection(org,'shipment',ship);
  IF EXISTS (
    SELECT FROM (SELECT kind,id::text AS ref,data FROM result WHERE state<>'excluded') expected
    FULL JOIN (SELECT e->>'kind' AS kind,e->>'source' AS ref,e FROM jsonb_array_elements(inspection->'events') e
      WHERE e->>'kind' IN ('accrual_cost','accrual_income','commission')) actual USING(kind,ref)
    WHERE expected.data IS NULL OR actual.e IS NULL OR actual.e->'amount' IS DISTINCT FROM expected.data->'amount'
       OR actual.e->>'state' IS DISTINCT FROM expected.data->>'state'
       OR actual.e ?| ARRAY['_xml','_pdf','pdf','xml','credential']
  ) OR public.lp_origin_inspection(org,'shipment',gen_random_uuid())->'events'<>'[]'::jsonb THEN
    RAISE EXCEPTION 'Shipment does not match the supported active sources';
  END IF;
  INSERT INTO organizations(id,nombre) VALUES(other_org,'Otra empresa local');
  INSERT INTO lp_connections(org,company,rfc,cutoff,state) VALUES(other_org,'local-other','BBB010101BB2',cutoff,'paused');
  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(draft,org,client,'Cliente local','TEST-DRAFT',cutoff-1,cutoff+30,'MXN',100,0,100,'Borrador','PPD');
  SELECT count(*) INTO queued FROM lp_outbox;
  inspection:=public.lp_origin_inspection(org,'sale',draft);
  IF coalesce(inspection->>'draftIssue','') NOT LIKE '%anterior al corte%'
    OR inspection->'events' IS DISTINCT FROM '[]'::jsonb
    OR public.lp_origin_inspection(other_org,'sale',draft) IS DISTINCT FROM '{"linked":true,"events":[]}'::jsonb
    OR public.lp_origin_inspection(other_org,'sale',sale) IS DISTINCT FROM '{"linked":true,"events":[]}'::jsonb
    OR public.lp_origin_inspection(other_org,'shipment',ship) IS DISTINCT FROM '{"linked":true,"events":[]}'::jsonb
    OR public.lp_origin_inspection(gen_random_uuid(),'sale',draft) IS DISTINCT FROM '{"linked":false,"events":[]}'::jsonb
    OR (SELECT count(*) FROM lp_outbox)<>queued THEN
    RAISE EXCEPTION 'Draft inspection did not respect cutoff, isolation or read-only access';
  END IF;
END $test$;
SELECT jsonb_build_object('excluded',count(*) FILTER(WHERE state='excluded'),
  'events',jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'source',id,'kind',kind,'data',data,'version',1))
    FILTER(WHERE state<>'excluded')) FROM result;
ROLLBACK;
