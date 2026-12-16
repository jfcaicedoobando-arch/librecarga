\set ON_ERROR_STOP on
BEGIN;
\i supabase/tests/rls/_helpers.sql

SELECT * FROM pg_temp.seed_org_pair('AUDIT-OPS', 'admin_org') \gset fx_
SELECT gen_random_uuid() cli, gen_random_uuid() prov, gen_random_uuid() emb,
       gen_random_uuid() emb2, gen_random_uuid() libre, gen_random_uuid() cierre,
       gen_random_uuid() fcl, gen_random_uuid() dem \gset
INSERT INTO public.clientes(id, organization_id, nombre, email, rfc)
VALUES (:'cli', :'fx_org_a', 'Demo Marítima','demo@example.test','AAA010101AAA');
INSERT INTO public.proveedores(id, organization_id, nombre, tipo, categoria)
VALUES (:'prov', :'fx_org_a', 'Demo Operador', 'Agente Aduanal', 'Logistico');
INSERT INTO public.embarques(id, organization_id, cliente_id, cliente_nombre, expediente, modo, tipo, estado, tipo_cambio_usd)
SELECT id, :'fx_org_a', :'cli', 'Demo Marítima', 'ELIMP0800'||n, 'Marítimo', 'Importación',
       (CASE WHEN id = :'cierre' THEN 'Entregado' ELSE 'Confirmado' END)::public.estado_embarque, 20
FROM unnest(ARRAY[:'emb', :'emb2', :'libre', :'cierre', :'fcl', :'dem']::uuid[]) WITH ORDINALITY AS e(id,n);
INSERT INTO public.factura_series(organization_id,codigo) VALUES(:'fx_org_a','QAOP') RETURNING id AS serie \gset

CREATE FUNCTION pg_temp.esperar_error(consulta text, codigo text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE consulta;
  EXCEPTION WHEN raise_exception OR check_violation THEN
    IF split_part(SQLERRM, ':', 1) <> codigo THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'Faltó el error %', codigo;
END;
$$;

CREATE FUNCTION pg_temp.cancelar(emb uuid) RETURNS void LANGUAGE sql AS $$
  SELECT public.avanzar_estado_embarque(emb,'Cancelado','fixture@example.test','Otro','Cancelación de prueba',gen_random_uuid());
$$;
CREATE FUNCTION pg_temp.venta(emb uuid, descripcion text DEFAULT 'Flete auditado', moneda text DEFAULT 'MXN')
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO public.conceptos_venta(organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva,aplica_iva,tasa_iva_aplicada)
  SELECT e.organization_id,e.id,$2,1,100,100,$3::public.moneda,'gravado_16',true,.16
  FROM public.embarques e WHERE e.id = emb RETURNING id;
$$;
CREATE FUNCTION pg_temp.crear(emb uuid, conceptos uuid[], mxn numeric DEFAULT 100, usd numeric DEFAULT 0)
RETURNS uuid LANGUAGE sql AS $$
  SELECT (public.crear_proforma_atomica(e.organization_id,e.id,e.cliente_id,e.cliente_nombre,e.expediente,null,
    conceptos,usd,usd*.16,usd*1.16,mxn,mxn*.16,mxn*1.16,null,null,30,.16)).id
  FROM public.embarques e WHERE e.id = emb;
$$;
CREATE FUNCTION pg_temp.convertir(ids uuid[], serie uuid) RETURNS uuid LANGUAGE sql AS $$
  SELECT id FROM public.convertir_proformas_a_factura(ids,serie,'PPD','99','G03',30,null,gen_random_uuid());
$$;

SELECT pg_temp.assert(NOT has_function_privilege('authenticated','public._totales_cierre_embarque(uuid,uuid)','EXECUTE'),
  'el cálculo interno no está publicado');
SELECT pg_temp.as_user(:'fx_admin_a');
SELECT pg_temp.crear(:'emb', ARRAY[pg_temp.venta(:'emb')]) AS p1 \gset
SELECT pg_temp.crear(:'emb2', ARRAY[pg_temp.venta(:'emb2')]) AS p2 \gset
SELECT public.actualizar_estado_cliente_proforma(:'p1','aceptada','Control local');
SELECT pg_temp.esperar_error(format('SELECT pg_temp.cancelar(%L)', :'emb'), 'LC_CANCEL_CON_PROFORMA');
SELECT pg_temp.esperar_error(format('UPDATE public.embarques SET estado=''Cancelado'' WHERE id=%L', :'emb'), 'LC_CANCEL_CON_PROFORMA');

SAVEPOINT factura_directa;
SELECT pg_temp.convertir(ARRAY[:'p1'::uuid],:'serie');
SELECT pg_temp.esperar_error(format('SELECT pg_temp.cancelar(%L)', :'emb'), 'LC_CANCEL_CON_FACTURA_BORRADOR');
SELECT pg_temp.esperar_error(format('UPDATE public.embarques SET estado=''Cancelado'' WHERE id=%L', :'emb'), 'LC_CANCEL_CON_FACTURA_BORRADOR');
ROLLBACK TO factura_directa;

-- Expedientes históricos ya cancelados antes de instalar el bloqueo.
SAVEPOINT precanceladas;
SELECT pg_temp.as_postgres();
SET LOCAL session_replication_role = replica;
UPDATE public.embarques SET estado='Cancelado' WHERE id IN (:'emb', :'emb2');
SET LOCAL session_replication_role = origin;
SELECT pg_temp.as_user(:'fx_admin_a');
SELECT pg_temp.esperar_error(format('SELECT public.actualizar_estado_cliente_proforma(%L,''aceptada'')', :'p2'), 'LC_EMBARQUE_CANCELADO');
SELECT pg_temp.esperar_error(format('SELECT pg_temp.convertir(ARRAY[%L::uuid],%L)', :'p1', :'serie'), 'LC_EMBARQUE_CANCELADO');
ROLLBACK TO precanceladas;

-- La principal y la secundaria deben quedar protegidas en las dos rutas.
SELECT public.actualizar_estado_cliente_proforma(:'p2','aceptada','Control local');
SELECT pg_temp.convertir(ARRAY[:'p1'::uuid,:'p2'::uuid],:'serie') AS fid \gset
SELECT pg_temp.assert(count(*)=2, 'dos vínculos activos') FROM public.factura_embarques WHERE factura_id=:'fid' AND activa;
SELECT pg_temp.esperar_error(format('SELECT pg_temp.cancelar(%L)', id), 'LC_CANCEL_CON_FACTURA_BORRADOR')
  FROM public.embarques WHERE id IN (:'emb', :'emb2');
SELECT pg_temp.as_postgres();
UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE id=:'fid';
SELECT pg_temp.as_user(:'fx_admin_a');
SELECT pg_temp.esperar_error(format('SELECT pg_temp.cancelar(%L)', id), 'LC_CANCEL_CON_CXC'),
       pg_temp.esperar_error(format('UPDATE public.embarques SET estado=''Cancelado'' WHERE id=%L', id), 'LC_CANCEL_CON_CXC')
  FROM public.embarques WHERE id IN (:'emb', :'emb2');
SELECT pg_temp.assert(count(*)=2, 'sin cancelaciones parciales') FROM public.embarques WHERE id IN (:'emb', :'emb2') AND estado='Confirmado';

-- La proforma cancelada no impide cerrar el expediente por cancelación.
SELECT pg_temp.venta(:'libre') AS venta \gset
SELECT pg_temp.crear(:'libre',ARRAY[:'venta'::uuid]) AS retirada \gset
SELECT public.eliminar_proforma_rpc(:'retirada');
SELECT pg_temp.cancelar(:'libre');
SELECT pg_temp.esperar_error(format('SELECT pg_temp.crear(%L,ARRAY[%L::uuid])', :'libre', :'venta'), 'LC_EMBARQUE_CANCELADO');

-- OPE2-03. Cálculo real, duplicación con otro contenedor y dos recálculos.
SELECT pg_temp.as_postgres();
INSERT INTO public.navieras(code,name) VALUES('OP12','Naviera Demo QA') RETURNING id nav \gset
INSERT INTO public.tipos_contenedor(code,name) VALUES('OP123','Tipo QA') RETURNING id tip \gset
INSERT INTO public.costeo_navieras_condiciones(organization_id,naviera_id,proveedor_id,dias_libres_demoras_default,moneda_demoras)
VALUES(:'fx_org_a',:'nav',:'prov',0,'USD') RETURNING id cond \gset
UPDATE public.embarques SET naviera='Naviera Demo QA',tipo_servicio='FCL',contenedor='QAAU0000123',
  tipo_contenedor='OP123',shipper='Demo Shipper',consignatario='Demo Llegada',etd='2026-10-01',eta='2026-10-03' WHERE id=:'fcl';
INSERT INTO public.embarque_contenedores(embarque_id,organization_id,numero_contenedor,tipo_contenedor,orden,fecha_descarga,fecha_devolucion,dias_libres_override)
VALUES(:'fcl',:'fx_org_a','QAAU0000123','OP123',1,'2026-10-03','2026-10-05',0);
INSERT INTO public.costeo_demoras_venta_tarifa(organization_id,tipo_contenedor_id,desde_dia,monto_por_dia_usd)
VALUES(:'fx_org_a',:'tip',1,15);
SELECT pg_temp.as_user(:'fx_admin_a');
SELECT pg_temp.venta(:'fcl');
SELECT public.reemplazar_demoras_tramos_rpc(:'cond',:'tip','[{"desde_dia":1,"monto_por_dia":10,"moneda":"USD"}]');
SELECT public.calcular_demoras_embarque(:'fcl');
SELECT pg_temp.assert(sum(monto) IS NOT DISTINCT FROM 20, 'costo original')
 FROM public.conceptos_costo WHERE embarque_id=:'fcl' AND deleted_at IS NULL;
SELECT pg_temp.assert(sum(total) IS NOT DISTINCT FROM 30, 'venta original')
 FROM public.conceptos_venta WHERE embarque_id=:'fcl' AND origen='demoras_auto' AND deleted_at IS NULL;
SELECT (public.duplicar_embarque_completo(:'fcl',
  '[{"num_contenedor":"QAAU0000134","tipo_contenedor":"OP123","peso_kg":100,"volumen_m3":2,"piezas":2}]',gen_random_uuid())->0->>'id')::uuid copia \gset
SELECT public.calcular_demoras_embarque(:'copia');
SELECT pg_temp.assert(count(*)=0, 'sin costo previo') FROM public.conceptos_costo WHERE embarque_id=:'copia' AND deleted_at IS NULL;
SELECT pg_temp.assert(count(*)=1 AND min(descripcion)='Flete auditado', 'sólo conserva venta manual')
 FROM public.conceptos_venta WHERE embarque_id=:'copia' AND deleted_at IS NULL;
UPDATE public.embarque_contenedores SET fecha_descarga='2026-10-10',fecha_devolucion='2026-10-13' WHERE embarque_id=:'copia';
SELECT public.calcular_demoras_embarque(:'copia');
SELECT public.calcular_demoras_embarque(:'copia');
SELECT pg_temp.assert(count(*)=1 AND sum(monto)=30, 'sin duplicar costos')
 FROM public.conceptos_costo WHERE embarque_id=:'copia' AND deleted_at IS NULL;
SELECT pg_temp.assert(count(*)=2 AND sum(total) FILTER (WHERE origen='demoras_auto')=45, 'sin duplicar ventas')
 FROM public.conceptos_venta WHERE embarque_id=:'copia' AND deleted_at IS NULL;

-- OPE2-04. Reclasificar y modificar en un paso, o en dos pasos con una nueva autorización.
SELECT pg_temp.venta(:'dem','Demora de contenedor') AS cargo \gset
SELECT public.autorizar_demora(id,'venta','autorizar',total,moneda::text,coalesce(updated_at,created_at),null)
 FROM public.conceptos_venta WHERE id=:'cargo';
UPDATE public.conceptos_venta SET descripcion='Estadía por contenedor',precio_unitario=260,total=260 WHERE id=:'cargo';
SELECT pg_temp.assert(count(*)=1, 'venta requiere revisión')
 FROM public.conceptos_venta WHERE id=:'cargo' AND autorizacion_estado='pendiente' AND autorizada_por IS NULL AND autorizada_at IS NULL;
SELECT pg_temp.esperar_error(format('SELECT pg_temp.crear(%L, ARRAY[%L::uuid],260)', :'dem', :'cargo'), 'LC_DEMORA_NO_AUTORIZADA');
SELECT public.autorizar_demora(id,'venta','autorizar',total,moneda::text,coalesce(updated_at,created_at),null)
 FROM public.conceptos_venta WHERE id=:'cargo';
SELECT pg_temp.crear(:'dem', ARRAY[:'cargo'::uuid],260);
INSERT INTO public.conceptos_costo(organization_id,embarque_id,proveedor_id,proveedor_nombre,concepto,monto,moneda)
VALUES(:'fx_org_a',:'dem',:'prov','Demo Operador','Demora de contenedor',100,'MXN') RETURNING id costo \gset
SELECT public.autorizar_demora(id,'costo','autorizar',monto,moneda::text,coalesce(updated_at,created_at),null)
 FROM public.conceptos_costo WHERE id=:'costo';
UPDATE public.conceptos_costo SET concepto='Estadía' WHERE id=:'costo';
SELECT public.autorizar_demora(id,'costo','autorizar',monto,moneda::text,coalesce(updated_at,created_at),null)
 FROM public.conceptos_costo WHERE id=:'costo';
UPDATE public.conceptos_costo SET monto=120 WHERE id=:'costo';
SELECT pg_temp.assert(count(*)=1,'costo renombrado requiere revisión por cambio posterior')
 FROM public.conceptos_costo WHERE id=:'costo' AND autorizacion_estado='pendiente';
SELECT pg_temp.as_postgres();
SELECT pg_temp.assert(count(*)=1,'bitácora de reclasificación y cambio')
 FROM public.bitacora_actividad WHERE entidad_id=:'dem' AND accion='demora_requiere_revision'
   AND detalles @> '{"cambio_clasificacion":true,"cambio_importe":true}';

-- OPE2-05. Facturas en dos monedas, prima y gastos con sus propias paridades.
INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,eur_mxn)
SELECT public.fecha_negocio_mx()-i,20,22 FROM generate_series(0,5) i
ON CONFLICT (fecha) DO UPDATE SET usd_mxn=20, eur_mxn=22;
INSERT INTO public.presupuesto_categorias(organization_id,nombre) VALUES(:'fx_org_a','Fletes Auditados') RETURNING id cat \gset
INSERT INTO public.proveedor_facturas(organization_id,proveedor_id,proveedor_nombre,folio_proveedor,categoria_presupuesto_id,
  fecha_emision,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,embarque_id)
VALUES(:'fx_org_a',:'prov','Demo Operador','QA-100',:'cat',current_date,'MXN',20,100,0,100,'Vigente','aprobada',:'cierre'),
      (:'fx_org_a',:'prov','Demo Operador','QA-101',:'cat',current_date,'USD',19,10,0,10,'Vigente','aprobada',:'cierre');
SELECT pg_temp.as_user(:'fx_admin_a');
INSERT INTO public.seguros_embarque(embarque_id,organization_id,aseguradora,numero_poliza,prima,moneda,vigencia_desde,vigencia_hasta)
VALUES(:'cierre',:'fx_org_a','Aseguradora Prueba','PL-TEST',10,'USD',current_date,current_date+10),
      (:'cierre',:'fx_org_a','Aseguradora Prueba','PL-MXN',25,'MXN',current_date,current_date+10);
SAVEPOINT sin_paridad;
SELECT pg_temp.as_postgres();
UPDATE public.embarques SET tipo_cambio_usd=NULL WHERE id=:'cierre';
SELECT pg_temp.assert(public._totales_cierre_embarque(:'cierre',:'fx_org_a') @>
  '{"seguros_prima_total":null,"cxp_total":290,"cxc_total":0,
    "desglose":{"seguros_prima":[{"moneda":"USD","nominal":10,"tc":null,"origen":"sin_tc","equivalente_mxn":null}]}}',
  'sin paridad no se publica una prima parcial');
ROLLBACK TO sin_paridad;
SELECT pg_temp.crear(:'cierre', ARRAY[pg_temp.venta(:'cierre'),pg_temp.venta(:'cierre','Flete USD','USD')],100,100) AS mixta \gset
SELECT public.actualizar_estado_cliente_proforma(:'mixta','aceptada','Control local');
SELECT pg_temp.convertir(ARRAY[:'mixta'::uuid],:'serie');
SELECT pg_temp.as_postgres();
UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE embarque_id=:'cierre';
SELECT pg_temp.as_user(:'fx_admin_a');
SELECT public.forzar_cierre_embarque(:'cierre','FORZAR CIERRE')->'snapshot'->'totales' AS totales \gset
SELECT pg_temp.assert(:'totales'::jsonb @> '{"moneda":"MXN","cxc_total":2436,"cxp_total":290,"seguros_prima_total":225,
  "desglose":{"cxc":[{"moneda":"USD","nominal":116,"tc":20,"equivalente_mxn":2320},{"moneda":"MXN","nominal":116,"tc":1}],
    "cxp":[{"moneda":"USD","tc":19,"origen":"cfdi"}],"seguros_prima":[{"moneda":"USD","tc":20,"origen":"embarque"}]}}',
  'equivalentes MXN y desglose por moneda, TC y fuente');
SELECT pg_temp.as_postgres();
SELECT pg_temp.assert(count(*)=1,'snapshot almacenado en el embarque') FROM public.embarques
 WHERE id=:'cierre' AND cerrado_snapshot->'totales'=:'totales'::jsonb;
SELECT pg_temp.assert(count(*)=1,'snapshot en la bitácora de cierre') FROM public.cierre_embarque_log
 WHERE embarque_id=:'cierre' AND snapshot->'totales'=:'totales'::jsonb;
ROLLBACK;
