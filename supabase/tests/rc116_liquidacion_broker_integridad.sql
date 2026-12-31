-- RC116-001/002/005. Cobro, comisión de broker y liquidación con datos sintéticos.
BEGIN;
DO $$
DECLARE
  tenant uuid:='c1234500-0000-4000-8000-000000000001';
  actor uuid:='c1234500-0000-4000-8000-000000000002';
  bkr uuid:='c1234500-0000-4000-8000-000000000003';
  cli uuid; factura uuid; payment uuid; commission uuid; i int;
BEGIN
  INSERT INTO organizations(id,nombre) VALUES(tenant,'Broker solo local');
INSERT INTO auth.users (id,email) VALUES('c1234500-0000-4000-8000-000000000099','admin-cobros@example.invalid');
INSERT INTO organization_members(organization_id,user_id,role) VALUES(tenant,'c1234500-0000-4000-8000-000000000099','admin_org');
INSERT INTO user_roles(user_id,role) VALUES('c1234500-0000-4000-8000-000000000099','admin_org') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
  INSERT INTO auth.users(id,email) VALUES(actor,'solo-broker@example.invalid');
  INSERT INTO user_roles(user_id,role) VALUES(actor,'broker') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO crm_brokers(id,organization_id,user_id,nombre,email,comision_pct) VALUES(bkr,tenant,actor,'Broker QA','solo-broker@example.invalid',10);
  INSERT INTO clientes(organization_id,nombre,email) VALUES(tenant,'Cliente local','solo-cliente@example.invalid') RETURNING id INTO cli;
  INSERT INTO facturas(organization_id,cliente_id,cliente_nombre,numero,fecha_emision,fecha_vencimiento,moneda,tipo_cambio,subtotal,iva,total,estado)
    VALUES(tenant,cli,'Cliente local','LC-QA-1',fecha_negocio_mx(),fecha_negocio_mx()+30,'MXN',1,60000,0,60000,'Emitida') RETURNING id INTO factura;
  FOR i IN 1..1 LOOP
    INSERT INTO pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,referencia)
      VALUES(tenant,factura,fecha_negocio_mx(),100,'MXN',1,100,'Transferencia','LOCAL-'||i) RETURNING id INTO payment;
    SELECT id INTO commission FROM comisiones_devengadas WHERE pago_factura_id=payment;
    IF commission IS NULL THEN
      INSERT INTO comisiones_devengadas(organization_id,pago_factura_id,factura_id,estado) VALUES(tenant,payment,factura,'Devengada') RETURNING id INTO commission;
    END IF;
    INSERT INTO comisiones_broker(organization_id,comision_devengada_id,pago_factura_id,factura_id,broker_id,utilidad_prorrateada_mxn,porcentaje_aplicado,comision_mxn,created_at)
      VALUES(tenant,commission,payment,factura,bkr,100,10,10,now());
  END LOOP;
END $$;

-- RC116-005. La última página contiene al único broker con comisión.
INSERT INTO crm_brokers(organization_id,nombre,email,comision_pct)
  SELECT 'c1234500-0000-4000-8000-000000000001','AA '||lpad(i::text,3,'0'),'sintetico-'||i||'@example.invalid',1 FROM generate_series(1,500)i;
INSERT INTO liquidaciones_broker(organization_id,broker_id,periodo,total_mxn,created_at)
  SELECT 'c1234500-0000-4000-8000-000000000001','c1234500-0000-4000-8000-000000000003',to_char(fecha_negocio_mx(),'YYYY-MM'),i,now()-i*interval '1 hour'
  FROM generate_series(1,201)i;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"sub":"c1234500-0000-4000-8000-000000000099","role":"authenticated"}',true);
DO $$
BEGIN
  IF NOT (SELECT count(*)=501 AND sum(devengado_mxn)=10 FROM crm_brokers_comisiones_resumen()) THEN RAISE EXCEPTION 'Saldo del último broker'; END IF;
  IF NOT (SELECT count(*)=201 AND sum(total_mxn)=20301 AND bool_and(revision AND broker='Broker QA')
          FROM crm_brokers_liquidaciones_revision(org_scope())) THEN RAISE EXCEPTION 'Faltan pendientes sin partidas'; END IF;
END $$;
-- RC116-001. El saldo posterior al recálculo es cero.
SAVEPOINT antes_recalculo;
SELECT public.crm_brokers_recalcular_comisiones();
DO $$
BEGIN
  PERFORM crm_generar_liquidacion_broker('c1234500-0000-4000-8000-000000000003',to_char(fecha_negocio_mx(),'YYYY-MM'));
  RAISE EXCEPTION 'Liquidó sin saldo';
EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LC_BROKER_SIN_DEVENGADO' THEN RAISE; END IF;
END $$;
ROLLBACK TO antes_recalculo;
SELECT set_config('audit.liq',crm_generar_liquidacion_broker('c1234500-0000-4000-8000-000000000003',to_char(fecha_negocio_mx(),'YYYY-MM'))::text,true);
SAVEPOINT liquidada;
RESET ROLE;
UPDATE liquidaciones_broker SET total_mxn=10.01 WHERE id=current_setting('audit.liq')::uuid;
SET LOCAL ROLE authenticated;
DO $$
BEGIN
  PERFORM crm_pagar_liquidacion_broker(current_setting('audit.liq')::uuid,fecha_negocio_mx(),'Revisión');
  RAISE EXCEPTION 'Pagó una diferencia de un centavo';
EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LC_BROKER_LIQUIDACION_REVISAR' THEN RAISE; END IF;
END $$;
ROLLBACK TO liquidada;
-- RC116-002. La baja antes del pago impide marcarlo pagado.
SELECT public.eliminar_pago_cliente((SELECT id FROM pagos_factura WHERE referencia='LOCAL-1'),'Reversión de cobro de prueba');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM crm_brokers_liquidaciones_revision(org_scope()) WHERE id=current_setting('audit.liq')::uuid AND revision AND recuperar_mxn=0)
    THEN RAISE EXCEPTION 'Falta excepción en liquidaciones pendientes'; END IF;
  PERFORM crm_pagar_liquidacion_broker(current_setting('audit.liq')::uuid,fecha_negocio_mx(),'Prueba');
  RAISE EXCEPTION 'Pagó tras la baja';
EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LC_BROKER_LIQUIDACION_REVISAR' THEN RAISE; END IF;
END $$;
ROLLBACK TO liquidada;
-- 0293. Sin aprobación de Administración o Gerencia comercial no se paga.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM crm_brokers_liquidaciones_revision(org_scope()) WHERE id=current_setting('audit.liq')::uuid AND NOT aprobada)
    THEN RAISE EXCEPTION 'La liquidación nació aprobada'; END IF;
  PERFORM crm_pagar_liquidacion_broker(current_setting('audit.liq')::uuid,fecha_negocio_mx(),'Prueba');
  RAISE EXCEPTION 'Pagó sin aprobación';
EXCEPTION WHEN raise_exception THEN IF SQLERRM <> 'LC_BROKER_LIQUIDACION_SIN_APROBAR' THEN RAISE; END IF;
END $$;
SELECT crm_aprobar_liquidacion_broker(current_setting('audit.liq')::uuid);
SELECT crm_pagar_liquidacion_broker(current_setting('audit.liq')::uuid,fecha_negocio_mx(),'Prueba');
SELECT public.eliminar_pago_cliente((SELECT id FROM pagos_factura WHERE referencia='LOCAL-1'),'Reversión de cobro de prueba');
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM crm_brokers_comisiones_resumen() WHERE broker='Broker QA' AND pagado_mxn=10 AND liquidado_pendiente_mxn=0)
    THEN RAISE EXCEPTION 'Se perdió el pago del resumen'; END IF;
  IF NOT EXISTS (SELECT 1 FROM crm_brokers_liquidaciones_revision(org_scope()) WHERE id=current_setting('audit.liq')::uuid AND revision AND recuperar_mxn=10)
    THEN RAISE EXCEPTION 'Se perdió el saldo por recuperar'; END IF;
END $$;
SELECT set_config('request.jwt.claims','{"sub":"c1234500-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $$
BEGIN
 IF broker_mis_comisiones_pagina(0)->'totales' IS DISTINCT FROM '{"pendiente":0,"liquidado":0,"pagado":10,"recuperar":10}'::jsonb
 THEN RAISE EXCEPTION 'El portal no concilia los pagos y las recuperaciones'; END IF;
END $$;
ROLLBACK;
