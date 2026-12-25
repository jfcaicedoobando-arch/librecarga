-- Native operating documents, bank entries and applications. Transaction owned by year-control.mjs.
CREATE TEMP TABLE banks AS
SELECT gen_random_uuid() AS id, code, amount, incorporated FROM
  (VALUES ('102-01',15000,DATE '2026-01-01'),('102-02',4000,DATE '2026-08-10')) b(code,amount,incorporated);
DO $seed$
DECLARE
  org uuid:='TEST_ORG'; client uuid:=gen_random_uuid(); vendor uuid:=gen_random_uuid(); category uuid:=gen_random_uuid();
  actor uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); foreign_vendor uuid:=gen_random_uuid();
BEGIN
  INSERT INTO organizations(id,nombre) VALUES(org,'Control anual local');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
  INSERT INTO organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
  INSERT INTO clientes(id,organization_id,nombre,email) VALUES(client,org,'Cliente de control',actor||'@example.test');
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES
    (vendor,org,'Proveedor de control','Logistico','Naviera','Nacional'),
    (foreign_vendor,org,'Proveedor extranjero de control','Logistico','Naviera','Extranjero');
  INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES(category,org,'Control anual');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,org,client,'DEMO-2026-817243','Marítimo','Importación','Confirmado',18.5);
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    SELECT id,org,code,'BBVA','MXN',amount,incorporated FROM banks;

  INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
      moneda,subtotal,iva,total,estado,metodo_pago)
    SELECT id,org,client,'Cliente de control',ref,ship,issued,issued+30,'MXN',base,base*vat,gross,'Borrador','PPD'
    FROM docs WHERE tag='sale';
  INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    SELECT id,org,ship,'Servicio',1,base,base,'MXN' FROM docs WHERE tag='sale';
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE organization_id=org;
  INSERT INTO proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,moneda,
    subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,rfc_proveedor,tipo_cambio_usd)
    SELECT id,org,CASE WHEN unit='MXN' THEN vendor ELSE foreign_vendor END,category,ref,unit::public.moneda,
      base,base*vat,gross,'Vigente','aprobada',issued,CASE WHEN unit='MXN' THEN gen_random_uuid()::text END,
      CASE WHEN unit='MXN' THEN 'AAA010101AAA' ELSE 'XEXX010101000' END,rate
    FROM docs WHERE tag='purchase';

  INSERT INTO pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
    monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    SELECT p.id,org,p.invoice,p.paid,p.mxn,'MXN',1,p.nominal,'Transferencia',b.id
    FROM payments p JOIN banks b ON b.code=p.bank WHERE p.tag='sale' ORDER BY p.paid;
  INSERT INTO pagos_proveedor(id,organization_id,proveedor_factura_id,fecha_pago,monto,moneda,tipo_cambio_usd,
    monto_en_moneda_factura,metodo_pago,cuenta_bancaria_id,referencia)
    SELECT p.id,org,p.invoice,p.paid,p.mxn,'MXN',p.rate,p.nominal,'Transferencia',b.id,p.ref
    FROM payments p JOIN banks b ON b.code=p.bank WHERE p.tag='purchase' ORDER BY p.paid;
  INSERT INTO bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,abono,saldo,hash_dedupe,origen)
    SELECT org,b.id,p.paid,'Control',p.ref,CASE WHEN p.tag='purchase' THEN p.mxn ELSE 0 END,
      CASE WHEN p.tag='sale' THEN p.mxn ELSE 0 END,
      b.amount+sum(CASE WHEN p.tag='sale' THEN p.mxn ELSE -p.mxn END)
        OVER(PARTITION BY b.id ORDER BY p.paid,p.ref),p.id::text,'estado_cuenta'
    FROM payments p JOIN banks b ON b.code=p.bank;
END $seed$;
SET CONSTRAINTS ALL IMMEDIATE;
SELECT jsonb_agg(jsonb_build_object('date',cutoff,'metrics',lp_balances('TEST_ORG',cutoff),
  'aux',(SELECT jsonb_object_agg(b.code,lp_bank_at('TEST_ORG',b.id,cutoff)) FROM banks b WHERE b.incorporated<=cutoff),
  'taxSales',(SELECT coalesce(sum(iva),0) FROM facturas WHERE organization_id='TEST_ORG' AND fecha_emision BETWEEN start_day AND cutoff),
  'taxPurchases',(SELECT coalesce(sum(iva),0) FROM proveedor_facturas WHERE organization_id='TEST_ORG' AND fecha_emision BETWEEN start_day AND cutoff),
  'usd',(SELECT sum(lp_open_at('TEST_ORG','purchase',id,cutoff)) FROM proveedor_facturas
    WHERE organization_id='TEST_ORG' AND moneda='USD'),
  'eur',(SELECT sum(lp_open_at('TEST_ORG','purchase',id,cutoff)) FROM proveedor_facturas
    WHERE organization_id='TEST_ORG' AND moneda='EUR')
) ORDER BY cutoff) FROM periods;
