-- CXC-01..06. Operaciones como administrador de la organización. Los estados
-- fiscales y las respuestas del banco se simulan localmente. Todo se revierte.
BEGIN;
\i supabase/tests/rls/_helpers.sql
SET LOCAL TIME ZONE 'UTC';
SELECT gen_random_uuid() as org, gen_random_uuid() as cli, gen_random_uuid() as uid,
       gen_random_uuid() as mx, gen_random_uuid() as us, gen_random_uuid() as emb,
       fecha_negocio_mx() as hoy \gset
INSERT INTO organizations(id,nombre) VALUES (:'org','Cartera ficticia');
INSERT INTO auth.users(id,email) VALUES (:'uid','cartera@example.invalid');
INSERT INTO organization_members(organization_id,user_id,role) VALUES (:'org',:'uid','admin_org');
INSERT INTO clientes(id,organization_id,nombre,email) VALUES(:'cli',:'org','Carga Norte','pruebas@example.invalid');
INSERT INTO embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado)
VALUES (:'emb',:'org',:'cli','ELIMP08001','Marítimo','Importación','Confirmado');
INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES (:'mx',:'org','Caja 1','BBVA','MXN',50000,:'hoy'::date-180),(:'us',:'org','Caja 2','BBVA','USD',5000,:'hoy'::date-180);
INSERT INTO tipos_cambio_dof(fecha,usd_mxn,eur_mxn) SELECT d::date,20,22 FROM generate_series(:'hoy'::date-180,:'hoy','1 day') d ON CONFLICT (fecha) DO UPDATE SET usd_mxn=20, eur_mxn=22;
INSERT INTO facturas(organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,fecha_emision,fecha_vencimiento,moneda,tipo_cambio,subtotal,iva,total,estado,metodo_pago)
SELECT :'org',:'cli','Carga Norte','BBB010101BBB','C-'||n,:'emb',:'hoy'::date-110,:'hoy'::date-dias,
  CASE WHEN n>10 THEN 'USD' ELSE 'MXN' END::moneda, CASE WHEN n>10 THEN 20 ELSE 1 END,100,16,116,'Borrador','PPD'
FROM unnest(array[-8,-7,0,1,30,31,60,61,90,91,10,15]) WITH ORDINALITY AS d(dias,n);
INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
SELECT id,organization_id,embarque_id,'Flete',1,100,100,moneda FROM facturas WHERE organization_id=:'org';
UPDATE facturas SET expediente=CASE WHEN numero='C-2' THEN '  ' ELSE 'Copia histórica' END
  WHERE organization_id=:'org' AND numero IN ('C-2','C-3');
UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE organization_id=:'org';
SELECT id AS f1 FROM facturas WHERE numero='C-1' AND organization_id=:'org' \gset
SELECT id AS f2 FROM facturas WHERE numero='C-2' AND organization_id=:'org' \gset
SELECT id AS f4 FROM facturas WHERE numero='C-4' AND organization_id=:'org' \gset
SELECT id AS f11 FROM facturas WHERE numero='C-11' AND organization_id=:'org' \gset

INSERT INTO clientes(organization_id,nombre,rfc,regimen_fiscal,codigo_postal,email)
VALUES (:'org','Carga Sur','CCC010101CCC','601','01000','sur@example.invalid') RETURNING id AS receptor \gset

-- Las mismas facturas, cliente y depósitos se reutilizan en escenarios aislados.
SAVEPOINT cartera;
UPDATE facturas SET cancellation_status='pending' WHERE id=:'f1';
UPDATE facturas SET cancellation_status='verifying' WHERE id=:'f4';
SELECT pg_temp.as_user(:'uid');
SELECT pg_temp.assert((
  SELECT count(*)=2 AND bool_and(expediente IS NOT DISTINCT FROM
    CASE WHEN numero='C-2' THEN 'ELIMP08001' ELSE 'Copia histórica' END)
  FROM cobranza_listado(:'cli') WHERE numero IN ('C-2','C-3')
), 'CxC conserva la copia de expediente y sólo completa el vacío desde el embarque');
SELECT pg_temp.assert((
  SELECT a.saldo_total=928 AND a.saldo_total=d.saldo AND a.d_1_30=116 AND a.d_1_30=d.vencido
    AND a.num_facturas=8 AND a.num_facturas=d.filas AND NOT d.en_cancelacion
    AND cobranza_conteo_vencidas(:'org')=8
    AND (cobranza_agregados(:'cli')->>'total_mxn')::numeric=a.saldo_total
  FROM cxc_aging_clientes(:'org',:'hoy') a CROSS JOIN (
    SELECT count(*) filas, sum(saldo) saldo, sum(saldo) FILTER (WHERE dias_vencido BETWEEN 1 AND 30) vencido,
           bool_or(id IN (:'f1',:'f4')) en_cancelacion
    FROM cobranza_listado(:'cli','MXN')
  ) d WHERE a.cliente_id=:'cli' AND a.moneda='MXN'
) IS TRUE,'CXC-01: detalle, CSV y agregados deben excluir las cancelaciones en trámite');
ROLLBACK TO cartera;

-- CXC-06. No hay TC del embarque ni notas USD. La factura USD no bloquea el cobro MXN.
SELECT pg_temp.as_user(:'uid');
SELECT registrar_pago_factura_atomico(:'f1',:'hoy',20,'MXN',1,20,'03','CXC-TC','',0,:'mx',gen_random_uuid());
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'mx')=50020 AND saldo_factura(:'f1')=96) IS TRUE,
  'CXC-06: convertir cero exigió TC');
SELECT pg_temp.as_postgres();
INSERT INTO factura_notas_credito(organization_id,factura_id,folio,monto,moneda,tipo_cambio,estado,uuid_fiscal)
VALUES(:'org',:'f11','NC-CXC',1,'USD',20,'Aplicada',gen_random_uuid()::text);
DO $$
BEGIN
  PERFORM venta_embarque_mxn_neta((SELECT f.embarque_id FROM facturas f JOIN factura_notas_credito n
    ON n.factura_id=f.id WHERE n.folio='NC-CXC' AND f.numero='C-11'),NULL,NULL);
  RAISE EXCEPTION 'CXC-06: una nota USD real exige TC';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'LC_TC_REQUERIDO:%' THEN RAISE; END IF;
END $$;
ROLLBACK TO cartera;

UPDATE embarques SET tipo_cambio_usd=20 WHERE id=:'emb';
SAVEPOINT cobros;
SELECT pg_temp.as_user(:'uid');
SELECT registrar_pago_factura_atomico(:'f1',:'hoy',5,'USD',20,100,'03','CXC-USD','',0,:'us',gen_random_uuid())->>'pago_id' AS pago1 \gset
SELECT registrar_pago_factura_atomico(:'f11',:'hoy',90,'USD',20,90,'03','CXC-USD2','',0,:'us',gen_random_uuid());
SELECT reasignar_pago_factura(:'pago1',:'f11',NULL,'Carga Norte',NULL) AS trasladado \gset
SELECT pg_temp.assert((saldo_factura(:'f1')=116 AND saldo_factura(:'f11')=21 AND saldo_cuenta_bancaria(:'us')=5095
  AND (SELECT monto_aplicado_factura=5 FROM pagos_factura WHERE id=:'trasladado')) IS TRUE,
  'CXC-05: aplicar 5 USD al saldo en USD, no los 100 MXN de la original');
SELECT eliminar_pago_cliente(:'trasladado','Prueba de baja tras reasignación individual');
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'us')=5090) IS TRUE,
  'CXC-05: el espejo generado sigue siendo reversible sin desvincular un extracto');
ROLLBACK TO cobros;

-- CXC-02. Sólo una aplicación cambia de receptor. El depósito conserva su identidad.
SELECT pg_temp.as_user(:'uid');
SELECT jsonb_build_object('cliente_id',:'cli','moneda','MXN','importe_recibido',60,'fecha_pago',:'hoy','forma_pago','03','referencia','CXC-LOT','cuenta_bancaria_id',:'mx','request_id',gen_random_uuid(),'renglones',jsonb_build_array(jsonb_build_object('factura_id',:'f1','monto',20),jsonb_build_object('factura_id',:'f2','monto',40))) as req \gset
SELECT registrar_pago_cliente_lote(:'req'::jsonb) as lote \gset
SELECT :'lote'::jsonb->>'lote_id' as lotid, :'lote'::jsonb->'pagos'->0->>'pago_id' as pago1,:'lote'::jsonb->'pagos'->1->>'pago_id' as pago2 \gset

SELECT pg_temp.assert((registrar_pago_cliente_lote(:'req'::jsonb)=:'lote'::jsonb) IS TRUE,'CXC-02: acuse del lote');
SELECT abrir_caso_refacturacion(:'f1',:'receptor','02','Cambio de receptor') AS caso \gset
-- Forzar un día de sesión distinto al mexicano incluso en CI diurno.
SELECT set_config('TimeZone', CASE WHEN (now() AT TIME ZONE 'Pacific/Kiritimati')::date <> :'hoy'::date
  THEN 'Pacific/Kiritimati' ELSE 'Etc/GMT+12' END, true);
SELECT duplicar_factura_para_refacturacion(:'caso') AS nueva \gset
SELECT pg_temp.assert((SELECT fecha_emision = :'hoy'::date AND fecha_vencimiento = :'hoy'::date + dias_credito
  FROM facturas WHERE id = :'nueva'), 'El borrador y el plazo usan la fecha mexicana');
SET LOCAL TIME ZONE 'UTC';
SELECT pg_temp.as_postgres();
UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE id=:'nueva';
UPDATE facturas SET cancellation_status='pending' WHERE id=:'f1';
SELECT pg_temp.as_user(:'uid');
SELECT reasignar_pago_factura(:'pago1',:'nueva',:'caso','Carga Sur',NULL) AS trasladado \gset
SELECT cerrar_caso_refacturacion(:'caso');
SELECT eliminar_pago_cliente(:'pago2','Baja de la segunda aplicación del lote') AS baja \gset
SELECT pg_temp.assert((
  saldo_cuenta_bancaria(:'mx')=50060 AND saldo_factura(:'nueva')=96
  AND (SELECT lote_id=:'lotid' FROM pagos_factura WHERE id=:'trasladado' AND deleted_at IS NULL)
  AND (:'baja'::jsonb->>'lote_pendiente_revision')::boolean
  AND (:'baja'::jsonb->>'movimientos_baja')::int=0
) IS TRUE,'CXC-02: una aplicación vigente conserva el depósito de 60 y exige revisión');
SELECT eliminar_pago_cliente(:'trasladado','Baja de la última aplicación del lote');
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'mx')=50000) IS TRUE,'CXC-02: última aplicación revierte el depósito una vez');
ROLLBACK TO cobros;

-- CXC-03. Cancelar el REP de un abono generado o importado no autoriza
-- utilizar un movimiento eliminado o pendiente de conciliación.
SELECT pg_temp.as_user(:'uid');
SELECT registrar_pago_factura_atomico(:'f1',:'hoy',20,'MXN',1,20,'03','CXC-REP','',0,:'mx',gen_random_uuid())->>'pago_id' AS pago1 \gset
SELECT abrir_caso_refacturacion(:'f1',:'receptor','02','Cambio de receptor') AS caso \gset
SELECT pg_temp.as_postgres();
UPDATE pagos_factura SET uuid_rep=gen_random_uuid(),estado_rep='Timbrado',timbrado_rep_en=now() WHERE id=:'pago1';
CREATE FUNCTION pg_temp.verificar_rep(p_pago uuid, p_caso uuid, p_uid uuid)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_nueva uuid;
BEGIN
  UPDATE pagos_factura SET estado_rep='Cancelado',rep_cancelado_en=now() WHERE id=p_pago;
  PERFORM pg_temp.as_user(p_uid);
  v_nueva := duplicar_factura_para_refacturacion(p_caso);
  PERFORM pg_temp.as_postgres();
  UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE id=v_nueva;
  UPDATE facturas SET cancellation_status='pending' WHERE id=(SELECT factura_id FROM pagos_factura WHERE id=p_pago);
  PERFORM pg_temp.as_user(p_uid);
  BEGIN
    PERFORM reasignar_pago_factura(p_pago,v_nueva,p_caso,'Carga Sur',NULL);
    RAISE EXCEPTION 'CXC-03: traslado sin abono vigente';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM NOT LIKE 'LC_REFACT_ABONO_PENDIENTE:%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.assert((saldo_factura(v_nueva)=116 AND EXISTS (
    SELECT 1 FROM refacturaciones WHERE id=p_caso AND estado='abierto' AND pago_nuevo_id IS NULL
  )) IS TRUE,'CXC-03: conservar caso y saldo sin inventar el pago');
END $$;
SAVEPOINT rep;
SELECT pg_temp.verificar_rep(:'pago1',:'caso',:'uid');
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'mx')=50000 AND EXISTS (
  SELECT 1 FROM bbva_movimientos WHERE pago_factura_id=:'pago1' AND deleted_at IS NOT NULL
)) IS TRUE,'CXC-03: no reactivar el espejo eliminado');
ROLLBACK TO rep;
UPDATE bbva_movimientos SET hash_dedupe='extracto-cxc', origen='estado_cuenta' WHERE pago_factura_id=:'pago1';
SELECT pg_temp.verificar_rep(:'pago1',:'caso',:'uid');
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'mx')=50020 AND EXISTS (
  SELECT 1 FROM bbva_movimientos WHERE hash_dedupe='extracto-cxc' AND deleted_at IS NULL
    AND pago_factura_id IS NULL AND estado_conciliacion='Pendiente'
)) IS TRUE,'CXC-03: el abono importado sigue pendiente y no se duplica');
ROLLBACK TO cobros;

-- CXC-04. Dos cobros de la misma factura, con verificación independiente del banco al cerrar.
SELECT pg_temp.as_user(:'uid');
SELECT registrar_pago_factura_atomico(:'f1',:'hoy',20,'MXN',1,20,'03','CXC-A','',0,:'mx',gen_random_uuid())->>'pago_id' AS pago1 \gset
SELECT registrar_pago_factura_atomico(:'f1',:'hoy',40,'MXN',1,40,'03','CXC-B','',0,:'mx',gen_random_uuid())->>'pago_id' AS pago2 \gset
SELECT abrir_caso_refacturacion(:'f1',:'receptor','02','Cambio de receptor') AS caso \gset
SELECT duplicar_factura_para_refacturacion(:'caso') AS nueva \gset
SELECT pg_temp.as_postgres();
UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE id=:'nueva';
UPDATE facturas SET cancellation_status='pending' WHERE id=:'f1';
SELECT pg_temp.as_user(:'uid');
SELECT reasignar_pago_factura(:'pago1',:'nueva',:'caso','Carga Sur',NULL) AS traslado1 \gset
DO $$
BEGIN
  PERFORM cerrar_caso_refacturacion((SELECT id FROM refacturaciones WHERE estado='abierto'));
  RAISE EXCEPTION 'CXC-04: cierre parcial';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'LC_REFACT_CIERRE_INCONSISTENTE: resuelve todos%' THEN RAISE; END IF;
END $$;
SELECT reasignar_pago_factura(:'pago2',:'nueva',:'caso','Carga Sur',NULL) AS traslado2 \gset
SAVEPOINT aplicado;
SELECT pg_temp.as_postgres();
UPDATE bbva_movimientos SET deleted_at=now() WHERE pago_factura_id=:'traslado1';
SELECT pg_temp.as_user(:'uid');
DO $$
BEGIN
  PERFORM cerrar_caso_refacturacion((SELECT id FROM refacturaciones WHERE estado='abierto'));
  RAISE EXCEPTION 'CXC-03: el primer pago perdió el abono tras el traslado';
EXCEPTION WHEN OTHERS THEN
  IF SQLERRM NOT LIKE 'LC_REFACT_ABONO_PENDIENTE:%' THEN RAISE; END IF;
END $$;
ROLLBACK TO aplicado;
SELECT cerrar_caso_refacturacion(:'caso');
SELECT pg_temp.assert((saldo_cuenta_bancaria(:'mx')=50060 AND saldo_factura(:'nueva')=56
  AND (SELECT estado='completado' FROM refacturaciones WHERE id=:'caso')
  AND (SELECT cancellation_status='pending' FROM facturas WHERE id=:'f1')) IS TRUE,
  'CXC-04: liquidar ambas aplicaciones sin alterar el estado fiscal');
SELECT pg_temp.as_postgres();
UPDATE facturas SET estado='Cancelada',cancellation_status='accepted' WHERE id=:'f1';
ROLLBACK;
