-- Regresión de soporte y reversión de devengos del puente. Sólo laboratorio.
BEGIN;
CREATE FUNCTION pg_temp.lp_check(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'LibrePaq: %',msg; END IF; END $$;
DO $test$
#variable_conflict use_variable
DECLARE
  org uuid:=gen_random_uuid(); client uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid();
  vendor uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  tiny uuid:=gen_random_uuid(); pr uuid:=gen_random_uuid(); sale uuid:=gen_random_uuid(); charge uuid:=gen_random_uuid(); other_charge uuid:=gen_random_uuid();
  cost_id uuid:=gen_random_uuid(); purchase uuid:=gen_random_uuid(); comm uuid; pay uuid:=gen_random_uuid();
  settlement uuid:=gen_random_uuid(); cutoff date:='2026-01-01'; data jsonb;
BEGIN
  INSERT INTO organizations(id,nombre) VALUES(org,'Laboratorio de provisiones');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(reviewer,reviewer||'@example.test','{"skip_auto_org":true}');
  INSERT INTO organization_members(organization_id,user_id,role) VALUES(org,reviewer,'contador');
  INSERT INTO user_roles(user_id,role) VALUES(reviewer,'contador') ON CONFLICT DO NOTHING;
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES(client,org,'Cliente sintético','qa@example.test');
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo) VALUES(vendor,org,'Proveedor sintético','Logistico','Naviera');
  INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Flete marítimo');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,org,client,'DEMO-2026-748901','Marítimo','Importación','Confirmado',20);
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,org,'Cuenta de prueba','BBVA','MXN',50,cutoff-30);
  INSERT INTO lp_connections(org,rfc,cutoff,state) VALUES(org,'AAA010101AAA',cutoff,'paused');

  INSERT INTO conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen)
    VALUES(cost_id,org,ship,vendor,'Servicio de transporte',100.1862018357,'USD','manual');
  INSERT INTO conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen)
    VALUES(tiny,org,ship,vendor,'Fracción sin importe',0.0002,'USD','manual');
  PERFORM pg_temp.lp_check(lp_source(org,'accrual_cost',tiny::text,cutoff)->>'state'='excluded',
    'un costo sin centavos no se propone');
  data:=lp_source(org,'accrual_cost',cost_id::text,cutoff);
  PERFORM pg_temp.lp_check(data @> '{"amount":100.19,"originalAmount":100.19,"coveredAmount":0,"state":"active"}'
    AND (data#>>'{allocations,0,amount}')::numeric=100.19,'redondeo de costo y distribución');
  INSERT INTO proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,embarque_id,folio_proveedor,
      moneda,tipo_cambio_usd,subtotal,iva,total,estado,fecha_emision)
    VALUES(purchase,org,vendor,cat,ship,'LP-P-01','USD',20,40,0,40,'Vigente',cutoff+3);
  INSERT INTO proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
    VALUES(org,purchase,cost_id,'Flete asignado',2,20);
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',reviewer,'role','authenticated')::text,true);
  PERFORM aprobar_factura_proveedor(purchase,true,'Flete documentado de prueba',
    (SELECT updated_at FROM proveedor_facturas WHERE id=purchase));
  data:=lp_source(org,'accrual_cost',cost_id::text,cutoff);
  PERFORM pg_temp.lp_check(data @> '{"amount":60.19,"originalAmount":100.19,"coveredAmount":40,"state":"active"}'
    AND (data#>>'{allocations,0,amount}')::numeric=60.19,'parcialidad de costo aprobada');

  INSERT INTO proformas(id,organization_id,embarque_id,numero,cliente_id,cliente_nombre,expediente)
    VALUES(pr,org,ship,'PF-MOCK-01',client,'Cliente sintético','DEMO-2026-748901');
  INSERT INTO conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,estado_facturacion,proforma_id,created_at)
    VALUES(charge,org,ship,'Honorarios',1,100,100,'MXN','en_proforma',pr,'2026-01-02 12:00Z'),
      (other_charge,org,ship,'Honorarios',1,50,50,'MXN','facturado',NULL,'2026-01-02 12:00Z');
  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(sale,org,client,'Cliente sintético','LP-F-01',ship,cutoff+40,cutoff+70,'MXN',40,0,40,'Borrador','PPD');
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,proforma_id_origen)
    VALUES(sale,org,ship,'Honorarios',1,40,40,'MXN',pr);
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=sale;
  data:=lp_source(org,'accrual_income',charge::text,cutoff);
  PERFORM pg_temp.lp_check(data @> '{"state":"active","amount":60,"coveredAmount":40,"originalAmount":100}'
    AND data->>'support'=charge::text AND (data#>>'{allocations,0,amount}')::numeric=60,'parcialidad de ingreso');
  -- Un mismo ingreso puede llegar por la factura, la proforma y la línea.
  -- Se conserva la validación por renglón sin multiplicar lo facturado.
  DECLARE
    p uuid:=gen_random_uuid(); v uuid:=gen_random_uuid(); f uuid:=gen_random_uuid();
  BEGIN
    INSERT INTO proformas(id,organization_id,embarque_id,numero,cliente_id,cliente_nombre,expediente)
      VALUES(p,org,ship,'PF-MOCK-02',client,'Cliente sintético','DEMO-2026-748901');
    INSERT INTO conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,
        moneda,estado_facturacion,proforma_id,created_at)
      VALUES(v,org,ship,'Maniobras',1,100,100,'MXN','en_proforma',p,cutoff);
    INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,
        fecha_vencimiento,moneda,subtotal,iva,total,estado,metodo_pago)
      VALUES(f,org,client,'Cliente sintético','LP-F-03',ship,cutoff+20,cutoff+50,'MXN',40,0,40,'Borrador','PPD');
    INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
      VALUES(f,org,ship,'Maniobras',1,40,40,'MXN');
    UPDATE proformas SET factura_secundaria_id=f WHERE id=p;
    PERFORM pg_temp.lp_check((SELECT covered=0 FROM lp_sale_coverage(org,v))
      AND (SELECT state='active' FROM lp_financial_sources WHERE organization_id=org AND kind='accrual_income' AND id=v),
      'el vínculo secundario no acredita un borrador');
    UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=f;
    PERFORM pg_temp.lp_check((SELECT covered=40 AND issue IS NULL FROM lp_sale_coverage(org,v))
      AND (SELECT state='cancelled' FROM lp_financial_sources WHERE organization_id=org AND kind='accrual_income' AND id=v),
      'la factura secundaria emitida acredita el ingreso aunque falte el origen de línea');
    UPDATE proformas SET estado_cliente='aceptada',factura_id=f,factura_secundaria_id=NULL WHERE id=p;
    PERFORM pg_temp.lp_check((SELECT covered=40 AND issue IS NULL FROM lp_sale_coverage(org,v)),
      'se reconoce la factura principal de la proforma');
    UPDATE proformas SET factura_id=NULL WHERE id=p;
    PERFORM pg_temp.lp_check((SELECT covered=0 FROM lp_sale_coverage(org,v))
      AND (SELECT state='active' FROM lp_financial_sources WHERE organization_id=org AND kind='accrual_income' AND id=v),
      'un concepto del mismo embarque no sustituye el vínculo eliminado');
    UPDATE proformas SET factura_secundaria_id=sale WHERE id=pr;
    PERFORM pg_temp.lp_check((SELECT covered=40 AND issue IS NULL FROM lp_sale_coverage(org,charge)),
      'la misma factura por línea y por proforma se cuenta una sola vez');
  END;

  data:=lp_source(org,'accrual_income',other_charge::text,cutoff);
  PERFORM pg_temp.lp_check(data->>'state'='pending' AND data ? 'issue','descripción coincidente no acredita vínculo');
  INSERT INTO conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,estado_facturacion,proforma_id)
    VALUES(org,ship,'Honorarios',1,35,35,'MXN','en_proforma',pr);
  PERFORM pg_temp.lp_check(lp_source(org,'accrual_income',charge::text,cutoff)->>'state'='pending',
    'varias líneas y cobertura parcial sin linaje deben revisarse');

  INSERT INTO conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,estado_facturacion,proforma_id,created_at)
    VALUES(org,ship,'Otra moneda',1,40,40,'USD','en_proforma',pr,'2026-01-01 12:00Z');
  INSERT INTO facturas(organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
    moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(org,client,'Cliente sintético','LP-F-02',ship,cutoff+41,cutoff+71,'MXN',95,0,95,'Borrador','PPD');
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,proforma_id_origen)
    SELECT f.id,org,ship,'Honorarios',1,95,95,'MXN',pr FROM facturas f WHERE f.organization_id=org AND f.numero='LP-F-02';
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE organization_id=org AND numero='LP-F-02';
  data:=lp_source(org,'accrual_income',charge::text,cutoff);
  PERFORM pg_temp.lp_check(data @> '{"state":"cancelled","amount":0,"coveredAmount":100,"cancelledOn":"2026-02-11"}'
    AND EXISTS(SELECT FROM lp_history_sources(org,cutoff,'2026-02-01') s WHERE s.source=charge::text)
    AND NOT EXISTS(SELECT FROM lp_history_sources(org,cutoff,cutoff) s WHERE s.source=charge::text),
    'reversión al cubrir la proforma en el mes de la factura final');
  INSERT INTO pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    VALUES(pay,org,sale,cutoff+41,40,'MXN',1,40,'Transferencia',bank);
  INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,embarque_id,vendedora_id,comision_mxn)
    VALUES(org,pay,sale,ship,reviewer,0) ON CONFLICT(pago_factura_id) DO UPDATE
      SET vendedora_id=reviewer,embarque_id=ship,comision_mxn=0 RETURNING id INTO comm;
  PERFORM pg_temp.lp_check(lp_source(org,'commission',comm::text,cutoff)->>'state'='excluded'
    AND NOT EXISTS (SELECT FROM lp_history_sources(org,cutoff,NULL) s WHERE s.source=comm::text),
    'el ancla sin importe no genera pólizas ni históricos');
  UPDATE comisiones_devengadas SET comision_mxn=7.25 WHERE id=comm;
  data:=lp_source(org,'commission',comm::text,cutoff);
  PERFORM pg_temp.lp_check(data @> '{"state":"active","amount":7.25}' AND data->>'support'=sale::text
    AND data->>'paymentId'=pay::text,'devengo con soporte del cobro');
  UPDATE lp_outbox q SET status='approved',payload=data WHERE q.org=org AND q.kind='commission' AND q.source=comm::text;
  UPDATE comisiones_devengadas SET comision_mxn=0 WHERE id=comm;
  PERFORM pg_temp.lp_check(lp_source(org,'commission',comm::text,cutoff)->>'state'='cancelled',
    'una comisión corregida a cero requiere reversión');
  INSERT INTO liquidaciones_comision(id,organization_id,vendedora_id,periodo,total_mxn,estado,metodo_pago,fecha_pago)
    VALUES(settlement,org,reviewer,'2026-02',7.25,'Pagada','Efectivo',cutoff+45);
  PERFORM pg_temp.lp_check(lp_source(org,'commission_payment',settlement::text,cutoff)->>'state'='pending',
    'no se propone una liquidación sin devengos');
  UPDATE comisiones_devengadas SET comision_mxn=7.25,liquidacion_id=settlement,estado='Liquidada' WHERE id=comm;
  data:=lp_source(org,'commission_payment',settlement::text,cutoff);
  PERFORM pg_temp.lp_check(data->>'state'='active' AND data#>>'{commissions,0,source}'=comm::text
    AND (data#>>'{commissions,0,amount}')::numeric=7.25,'la liquidación identifica el devengo');
  UPDATE lp_outbox q SET status='approved',payload=data WHERE q.org=org AND q.kind='commission_payment' AND q.source=settlement::text;
  UPDATE comisiones_devengadas SET comision_mxn=6.75 WHERE id=comm;
  PERFORM pg_temp.lp_check(lp_source(org,'commission_payment',settlement::text,cutoff)->>'state'='pending'
    AND EXISTS(SELECT FROM lp_outbox q WHERE q.org=org AND q.kind='commission_payment' AND q.source=settlement::text
      AND q.status='queued'),'la corrección vuelve a evaluar la liquidación');
  PERFORM pg_temp.lp_check(NOT has_function_privilege('authenticated','public.lp_sale_coverage(uuid,uuid)','EXECUTE')
    AND NOT has_table_privilege('authenticated','public.lp_commission_origins','SELECT'),'soporte privado');
END $test$;
ROLLBACK;
