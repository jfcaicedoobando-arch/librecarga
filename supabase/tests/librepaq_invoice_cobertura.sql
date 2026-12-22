-- Invoice aprobada con cobertura parcial de un costo ya estimado.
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
  INSERT INTO proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor) VALUES(vendor,org,'Proveedor sintético','Logistico','Naviera','Extranjero');
  INSERT INTO presupuesto_categorias(id,organization_id,nombre) VALUES(cat,org,'Flete marítimo');
  INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,org,client,'DEMO-2026-748901','Marítimo','Importación','Confirmado',20);
  INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,org,'Cuenta de prueba','BBVA','MXN',50,cutoff-30);
  INSERT INTO lp_connections(org,rfc,cutoff,state,conciliacion_2027) VALUES(org,'AAA010101AAA',cutoff,'paused',true);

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
  data:=invoice_control(purchase);
  PERFORM pg_temp.lp_check(data @> '[{"review":false,"currency":"USD","original":100.19,"covered":40,"remaining":60.19}]'
    AND jsonb_array_length(data)=1 AND data#>>'{0,source}'=cost_id::text,'Cobertura parcial sin duplicar');
  PERFORM pg_temp.lp_check(lp_source(org,'purchase',purchase::text,cutoff)->'costCoverage'=data,'Resumen del despacho');
  data:='{"version":"0","pais":"chn","identificacion":"DEMO","beneficiario":"Nombre","transporte":"Guía","fin_servicio":"2026-01-02","comprobante":"Prueba"}';
  PERFORM invoice_documentar(purchase,data);
  BEGIN
    PERFORM invoice_documentar(purchase,data);
    RAISE EXCEPTION 'Se aceptó una versión anterior';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_INVOICE_VERSION' THEN RAISE; END IF; END;
  IF has_function_privilege('authenticated','public.invoice_cobertura(uuid,uuid,date)','EXECUTE')
    OR has_function_privilege('anon','public.invoice_control(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Permiso amplio'; END IF;
  PERFORM set_config('request.jwt.claims','{}',true);
  BEGIN
    PERFORM invoice_control(purchase);
    RAISE EXCEPTION 'Se permitió consulta sin sesión';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_CXP_PERMISO' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
