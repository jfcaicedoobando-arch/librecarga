-- Fuentes puente F1–F6. Se ejecuta tras 0156–0159 en PostgreSQL aislado.
BEGIN;
CREATE FUNCTION pg_temp.check_source(ok boolean,msg text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Fallo de fuente LibrePaq: %',msg; END IF; END $$;
DO $test$
#variable_conflict use_variable
DECLARE
  org uuid:=gen_random_uuid(); other_org uuid:=gen_random_uuid(); client uuid:=gen_random_uuid();
  vendor uuid:=gen_random_uuid(); cat uuid:=gen_random_uuid(); reviewer uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  sale uuid:=gen_random_uuid(); purchase uuid:=gen_random_uuid(); charge uuid:=gen_random_uuid(); cost_id uuid:=gen_random_uuid();
  fiscal uuid:=gen_random_uuid(); credit_id uuid:=gen_random_uuid(); bank2 uuid:=gen_random_uuid(); transfer_id uuid:=gen_random_uuid(); pay uuid:=gen_random_uuid(); insurance uuid:=gen_random_uuid(); advance_id uuid:=gen_random_uuid();
  cutoff date:=date '2026-03-01'; value jsonb; state_before integer;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(org,'Embarques de prueba'),(other_org,'Organización de contraste');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(reviewer,reviewer||'@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,reviewer,'contador');
  INSERT INTO public.user_roles(user_id,role) VALUES(reviewer,'contador') ON CONFLICT DO NOTHING;
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(client,org,'Cliente sintético','qa@example.test');
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo) VALUES(vendor,org,'Naviera sintética','Logistico','Naviera');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Flete marítimo');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,org,client,'DEMO-2026-748001','Marítimo','Importación','Confirmado',20);
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,org,'Cuenta de prueba','BBVA','MXN',50,cutoff-30);
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
      moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(sale,org,client,'Cliente sintético','LP-F-01',ship,cutoff-5,cutoff+30,'MXN',100,16,116,'Borrador','PPD');
  INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(sale,org,ship,'Flete',1,80,80,'MXN'), (sale,org,ship,'CUS-DTA · Derecho de trámite',1,20,20,'MXN');
  UPDATE public.facturas SET estado='Emitida',uuid_fiscal=fiscal::text WHERE id=sale;
  INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen)
    VALUES(cost_id,org,ship,vendor,'Servicio de transporte',100,'USD','manual');
  INSERT INTO public.conceptos_venta(id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(charge,org,ship,'Honorarios',1,50,50,'MXN');
  INSERT INTO public.lp_connections(org,rfc,cutoff,state) VALUES(org,'AAA010101AAA',cutoff,'paused');
  PERFORM pg_temp.check_source(NOT EXISTS(SELECT FROM public.lp_outbox WHERE lp_outbox.org=org),'La organización sin enlace no debe emitir');
  PERFORM pg_temp.check_source(public.lp_seed(org,cutoff)>=4,'Semilla con apertura, cartera y provisiones');
  PERFORM pg_temp.check_source((SELECT count(*) FROM public.lp_outbox WHERE lp_outbox.org=org AND kind='sale' AND source=sale::text)=1,'Una factura encolada');
  SELECT count(*) INTO state_before FROM public.lp_outbox WHERE lp_outbox.org=org;
  PERFORM public.lp_seed(org,cutoff);
  PERFORM pg_temp.check_source((SELECT count(*) FROM public.lp_outbox WHERE lp_outbox.org=org)=state_before,'La semilla repetida conserva los eventos no materializados');
  value:=public.lp_source(org,'sale',sale::text,cutoff);
  PERFORM pg_temp.check_source((public.lp_document_split(org,'sale',sale,116)->0->>'amount')::numeric=92.8
    AND (public.lp_document_split(org,'sale',sale,116)->1->>'amount')::numeric=23.2,'Reparto bruto de cartera antes del corte');
  -- Un solo centavo repartido 80/20 no debe crear una partida de importe cero.
  PERFORM pg_temp.check_source(
    jsonb_array_length(public.lp_document_split(org,'sale',sale,0.01))=1
    AND (public.lp_document_split(org,'sale',sale,0.01)->0->>'amount')::numeric=0.01,
    'Reparto sin partidas de cero y sin perder el último centavo');
  PERFORM pg_temp.check_source((value->>'openAmount')::numeric=116 AND (value->>'amount')::numeric=116
    AND value->>'state'='active' AND (value->'allocations'->0->>'amount')::numeric=80
    AND (value->'allocations'->1->>'amount')::numeric=20 AND (value->'allocations'->1->>'thirdParty')::boolean,
    'A14. Saldo bruto y bases netas sin trasladar el impuesto al DTA');
  PERFORM pg_temp.check_source(public.lp_source(other_org,'sale',sale::text,cutoff)->>'state'='cancelled','El UUID de otra organización carece de fuente');
  value:=public.lp_source(org,'receipt','opening:'||bank,cutoff);
  PERFORM pg_temp.check_source((value->>'amount')::numeric=50 AND (value->>'openAmount')::numeric=50 AND (value->>'date')::date=cutoff-1,'Saldo inicial real del banco');
  PERFORM pg_temp.check_source(public.lp_source(org,'payment','opening:'||bank,cutoff)->>'state'='excluded','Una apertura acreedora no duplica el depósito');
  INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,cuenta_bancaria_id)
    VALUES(pay,org,sale,cutoff,40,'MXN',1,40,'Transferencia',bank);
  PERFORM pg_temp.check_source((public.lp_source(org,'sale',sale::text,cutoff)->>'openAmount')::numeric=116,'Cobro posterior no reduce la apertura');
  value:=public.lp_source(org,'receipt',pay::text,cutoff);
  PERFORM pg_temp.check_source(value->>'bankId'=bank::text AND (value->'applications'->0->>'applied')::numeric=40 AND value->'applications'->0->>'uuid'=fiscal::text,'Cobro y aplicación a factura');
  PERFORM pg_temp.check_source(public.lp_source(org,'rep',pay::text,cutoff)->>'state' IN ('pending','excluded'),'Un pago sin timbre nunca transmite un REP timbrado');
  value:=public.lp_source(org,'accrual_cost',cost_id::text,cutoff);
  PERFORM pg_temp.check_source(value->>'state'='active' AND (value->>'amount')::numeric=100 AND (value->>'rate')::numeric=20,'Provisión USD sustentada por el embarque');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,embarque_id,folio_proveedor,
      moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision)
    VALUES(purchase,org,vendor,cat,ship,'LP-P-01','USD',20,100,16,116,'Vigente','aprobada',cutoff);
  INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
    VALUES(org,purchase,cost_id,'Flete asignado',1,100);
  PERFORM pg_temp.check_source(public.lp_source(org,'accrual_cost',cost_id::text,cutoff)->>'state'='active','La captura sin aprobar mantiene el devengo');
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub',reviewer,'role','authenticated')::text, true);
  PERFORM public.aprobar_factura_proveedor(purchase,true,'Flete documentado de prueba',
    (SELECT updated_at FROM public.proveedor_facturas WHERE id=purchase));
  PERFORM pg_temp.check_source(public.lp_source(org,'accrual_cost',cost_id::text,cutoff)->>'state'='cancelled','La factura definitiva revierte la misma provisión');
  PERFORM pg_temp.check_source(public.lp_source(org,'accrual_income',charge::text,cutoff)->>'support'=charge::text
    AND public.lp_source(org,'accrual_income',charge::text,cutoff)->'allocations'->0->>'shipmentId'=ship::text,'Provisión de venta identifica concepto y embarque');
  value:=public.lp_source(org,'purchase',purchase::text,cutoff);
  PERFORM pg_temp.check_source(value->>'currency'='USD' AND (value->'allocations'->0->>'amount')::numeric=116,'Compra en USD y reparto en moneda fiscal');
  INSERT INTO public.seguros_embarque(id,organization_id,embarque_id,aseguradora,numero_poliza,prima,moneda,vigencia_desde,vigencia_hasta)
    VALUES(insurance,org,ship,'Aseguradora sintética','LP-SEG-01',116,'USD',cutoff,cutoff+365);
  PERFORM pg_temp.check_source(public.lp_source(org,'insurance',insurance::text,cutoff)->>'state'='active','Póliza sin factura ligada');
  INSERT INTO public.anticipos_proveedor(id,organization_id,proveedor_id,fecha_anticipo,monto,moneda,estado,saldo_disponible)
    VALUES(advance_id,org,vendor,cutoff-2,30,'MXN','disponible',30);
  PERFORM pg_temp.check_source((public.lp_source(org,'advance',advance_id::text,cutoff)->>'openAmount')::numeric=30,'Anticipo previo disponible al corte');
  -- Un centavo faltante no liquida un anticipo ni genera un nuevo evento.
  SELECT count(*) INTO state_before FROM public.lp_outbox WHERE lp_outbox.org=org;
  BEGIN
    UPDATE public.anticipos_proveedor SET estado='devuelto',monto_devuelto=29.99 WHERE id=advance_id;
    RAISE EXCEPTION 'Se aceptó una devolución incompleta';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_ANTICIPO_DEVOLUCION_TOTAL:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.check_source(
    (SELECT saldo_disponible=30 AND estado='disponible' FROM public.anticipos_proveedor WHERE id=advance_id)
    AND (SELECT count(*) FROM public.lp_outbox WHERE lp_outbox.org=org)=state_before,
    'Un anticipo rechazado debe conservar su saldo y su cola');
  value:=public.lp_balances(org,cutoff);
  PERFORM pg_temp.check_source((value->>'cxc')::numeric=76 AND (value->>'cxp')::numeric=2320 AND (value->>'costs')::numeric=2000 AND (value->>'revenue')::numeric=0,'Saldos netos y actividad documental del mes, sin doble gasto: '||value::text);
  PERFORM pg_temp.check_source((public.lp_balances(org,cutoff-1)->>'cxc')::numeric=116,'El corte anterior al pago retiene saldo total');
  INSERT INTO public.factura_notas_credito(id,organization_id,factura_id,folio,monto,moneda,tipo_cambio,estado,fecha_emision,conceptos,uuid_fiscal)
    VALUES(credit_id,org,sale,'LP-NC',23.2,'MXN',1,'Borrador',cutoff+1,'[{"cantidad":1,"precio_unitario":20}]',credit_id::text);
  UPDATE public.factura_notas_credito SET estado='Timbrada' WHERE id=credit_id;
  value:=public.lp_source(org,'sale_credit',credit_id::text,cutoff);
  PERFORM pg_temp.check_source(value->>'relatedUuid'=fiscal::text AND (public.lp_balances(org,cutoff+1)->>'cxc')::numeric=52.8,'Nota timbrada netea la factura por su UUID');
  UPDATE public.factura_notas_credito SET estado='Cancelada',cancelado_en=(cutoff+2)::timestamp AT TIME ZONE 'America/Mexico_City' WHERE id=credit_id;
  PERFORM pg_temp.check_source(public.lp_source(org,'sale_credit',credit_id::text,cutoff)->>'state'='cancelled'
    AND (public.lp_source(org,'sale_credit',credit_id::text,cutoff)->>'cancelledOn')::date=cutoff+2 AND (public.lp_balances(org,cutoff+1)->>'cxc')::numeric=52.8 AND (public.lp_balances(org,cutoff+2)->>'cxc')::numeric=76,'Baja de NC conserva el saldo de ayer y revierte en su fecha');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank2,org,'USD prueba','USD',0,cutoff-3);
  INSERT INTO public.traspasos_bancarios(id,organization_id,folio,cuenta_origen_id,cuenta_destino_id,fecha,monto_origen,moneda_origen,
    monto_destino,moneda_destino,tipo_cambio,comision)
    VALUES(transfer_id,org,'LP-TRA-01',bank,bank2,cutoff+3,200,'MXN',10,'USD',20,5);
  value:=public.lp_source(org,'transfer',transfer_id::text,cutoff);
  PERFORM pg_temp.check_source(value->>'bankId'=bank::text AND value->>'targetBankId'=bank2::text AND (value->>'targetAmount')::numeric=10
    AND value->>'targetCurrency'='USD' AND (value->>'fee')::numeric=5,'Traspaso conserva cuentas, currencies, ambas patas y comisión');
  UPDATE public.traspasos_bancarios SET estado='Cancelado' WHERE id=transfer_id;
  PERFORM pg_temp.check_source(public.lp_source(org,'transfer',transfer_id::text,cutoff)->>'state'='cancelled','Reversión del mismo traspaso');
  PERFORM pg_temp.check_source((public.lp_balances(other_org,cutoff)->>'banks')::numeric=0 AND (public.lp_balances(other_org,cutoff)->>'cxc')::numeric=0,
    'La segunda organización no hereda cartera ni cuentas');
  PERFORM pg_temp.check_source(NOT has_function_privilege('authenticated','public.lp_source(uuid,text,text,date)','EXECUTE')
    AND has_function_privilege('service_role','public.lp_source(uuid,text,text,date)','EXECUTE'),'RPC de fuentes sólo para servicio');
  -- Cada póliza se registró por 2,283.83 MXN. Redondear al final perdería un centavo.
  value:=public.lp_balances(org,cutoff);
  FOR n IN 1..2 LOOP
    purchase:=gen_random_uuid();
    INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,embarque_id,folio_proveedor,
        moneda,tipo_cambio_usd,subtotal,iva,total,estado,fecha_emision)
      VALUES(purchase,org,vendor,cat,ship,'LP-CENT-'||n,'USD',18.50,123.45,0,123.45,'Vigente',cutoff);
    INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,descripcion,cantidad,monto)
      VALUES(org,purchase,'Flete internacional',1,123.45);
    PERFORM public.aprobar_factura_proveedor(purchase,true,'Flete en USD',
      (SELECT updated_at FROM public.proveedor_facturas WHERE id=purchase));
  END LOOP;
  PERFORM pg_temp.check_source((public.lp_balances(org,cutoff)->>'cxp')::numeric-(value->>'cxp')::numeric=4567.66,
    'Cuentas por pagar en pesos respetan los centavos de cada factura');
  PERFORM pg_temp.check_source((public.lp_balances(org,cutoff)->>'costs')::numeric-(value->>'costs')::numeric=4567.66,
    'Costos en pesos respetan los centavos de cada factura');

  -- Al cancelar en otro mes el cierre conserva el movimiento original en ambos casos.
  advance_id:=gen_random_uuid();
  INSERT INTO public.anticipos_proveedor(id,organization_id,proveedor_id,fecha_anticipo,monto,moneda,
    estado,saldo_disponible,cuenta_bancaria_id,metodo_pago)
    VALUES(advance_id,org,vendor,cutoff+1,30,'MXN','disponible',30,bank,'Transferencia');
  value:=public.lp_source(org,'advance',advance_id::text,cutoff);
  UPDATE public.anticipos_proveedor SET deleted_at='2026-04-02 12:00Z' WHERE id=advance_id;
  PERFORM pg_temp.check_source(value->>'state'='active'
    AND public.lp_source(org,'advance',advance_id::text,cutoff)->'priorMovement'=value,
    'Respaldo de anticipo del mes anterior');

  transfer_id:=gen_random_uuid();
  INSERT INTO public.traspasos_bancarios(id,organization_id,folio,cuenta_origen_id,cuenta_destino_id,fecha,
    monto_origen,moneda_origen,monto_destino,moneda_destino,tipo_cambio,comision)
    VALUES(transfer_id,org,'LP-TRA-02',bank,bank2,cutoff+3,200,'MXN',10,'USD',20,5);
  value:=public.lp_source(org,'transfer',transfer_id::text,cutoff);
  UPDATE public.traspasos_bancarios SET deleted_at='2026-04-02 12:00Z' WHERE id=transfer_id;
  PERFORM pg_temp.check_source(value->>'state'='active'
    AND public.lp_source(org,'transfer',transfer_id::text,cutoff)->'priorMovement'=value,
    'Respaldo de traspaso del mes anterior');

  -- La diferencia de subtotal sigue siendo un bloqueo para una compra extranjera sin UUID.
  vendor:=gen_random_uuid();
  purchase:=gen_random_uuid();
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor,pais)
    VALUES(vendor,org,'Proveedor extranjero','Logistico','Naviera','Extranjero','Estados Unidos');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
    moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,archivo_pdf_url)
    VALUES(purchase,org,vendor,cat,'LP-EXT-01','MXN',100,16,116,'Vigente','aprobada',cutoff,'invoice.pdf');
  value:=public.lp_source(org,'purchase',purchase::text,cutoff);
  PERFORM pg_temp.check_source(value->>'issue' LIKE 'El subtotal extranjero difiere del total.%',
    'La compra sin UUID exige desglose si subtotal y total difieren');
END
$test$;
ROLLBACK;
