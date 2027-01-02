-- Proyección de una relación ya aprobada. Toda la prueba corre en rollback.
BEGIN;
SET LOCAL ROLE postgres;
\i supabase/tests/rls/_helpers.sql

DO $prueba$
DECLARE
 fx record;
 cliente uuid:=gen_random_uuid();
 cliente_ajeno uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid();
 categoria uuid:=gen_random_uuid();
 origen_id uuid:=gen_random_uuid();
 destino_id uuid:=gen_random_uuid();
 ajeno_id uuid:=gen_random_uuid();
 base_origen uuid:=gen_random_uuid();
 ajuste_origen uuid:=gen_random_uuid();
 base_sustituida uuid:=gen_random_uuid();
 base_destino uuid:=gen_random_uuid();
 compra_origen uuid:=gen_random_uuid();
 compra_destino uuid:=gen_random_uuid();
 pago_origen uuid:=gen_random_uuid();
 pago_destino uuid:=gen_random_uuid();
 nc_origen uuid:=gen_random_uuid();
 dia date:=public.fecha_negocio_mx()-30;
 p jsonb;
 q jsonb;
 mxn_antes numeric;
 a public.mcp_accesos;
BEGIN
 SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('FUSION_COMPLEMENTARIA_REPORTES');

 -- Filas históricas sintéticas como las recibe este lector de una aprobación
 -- anterior. La suite de escritura prueba las validaciones de esa aprobación.
 PERFORM set_config('session_replication_role','replica',true);
 INSERT INTO public.clientes(id,organization_id,nombre,email)
 VALUES(cliente,fx.org_a,'Cliente de prueba','fusion-a@example.test'),
   (cliente_ajeno,fx.org_b,'Cliente ajeno','fusion-b@example.test');
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo)
 VALUES(proveedor,fx.org_a,'Naviera de prueba','Logistico','Naviera');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre)
 VALUES(categoria,fx.org_a,'Flete de prueba');
 INSERT INTO public.embarques
   (id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd,eta)
 VALUES(origen_id,fx.org_a,cliente,'ELIMP99140','Marítimo','Importación','Cerrado',17,dia),
   (destino_id,fx.org_a,cliente,'ELIMP99222','Marítimo','Importación','Cerrado',24,dia),
   (ajeno_id,fx.org_b,cliente_ajeno,'ELIMP99222','Marítimo','Importación','Cerrado',87,dia);
 INSERT INTO public.conceptos_costo
   (id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda,origen)
 VALUES(base_origen,fx.org_a,origen_id,proveedor,'Flete',90,'USD','manual'),
   (ajuste_origen,fx.org_a,origen_id,proveedor,'Ajuste fiscal',10,'USD','ajuste_factura_proveedor'),
   (base_sustituida,fx.org_a,destino_id,proveedor,'Flete',90,'USD','manual'),
   (base_destino,fx.org_a,destino_id,proveedor,'Flete',90,'USD','manual');
 INSERT INTO public.proveedor_facturas
   (id,organization_id,proveedor_id,categoria_presupuesto_id,embarque_id,folio_proveedor,
    folio_interno,moneda,subtotal,iva,total,tipo_cambio_usd,fecha_emision,estado,estado_aprobacion)
 VALUES(compra_origen,fx.org_a,proveedor,categoria,origen_id,'FLETE991','PF-00991',
   'USD',100,16,116,20,dia,'Pagada','aprobada'),
   (compra_destino,fx.org_a,proveedor,categoria,destino_id,'FLETE992','PF-00992',
   'USD',90,14.4,104.4,24,dia,'Pagada','aprobada');
 INSERT INTO public.proveedor_facturas_conceptos
   (organization_id,proveedor_factura_id,concepto_costo_id,descripcion,cantidad,monto)
 VALUES(fx.org_a,compra_origen,base_origen,'Flete',2,50),
   (fx.org_a,compra_origen,ajuste_origen,'Ajuste fiscal',1,10),
   (fx.org_a,compra_destino,base_destino,'Flete',1,90);
 INSERT INTO public.proveedor_notas_credito
   (id,organization_id,proveedor_factura_id,folio_nc,fecha,monto,moneda,estado,subtotal,tipo_cambio,tipo_cambio_mxn)
 VALUES(nc_origen,fx.org_a,compra_origen,'NC991',dia+1,11.6,'USD','Aplicada',10,18,18);
 INSERT INTO public.pagos_proveedor
   (id,organization_id,proveedor_factura_id,fecha_pago,monto,monto_en_moneda_factura,moneda,tipo_cambio_usd)
 VALUES(pago_origen,fx.org_a,compra_origen,dia+2,104.4,104.4,'USD',20),
   (pago_destino,fx.org_a,compra_destino,dia+2,104.4,104.4,'USD',24);
 PERFORM set_config('session_replication_role','origin',true);

 PERFORM pg_temp.as_user(fx.admin_a);
 p:=public.pnl_financiero_embarque(origen_id);
 PERFORM pg_temp.assert((p#>>'{costo,real_mxn}')::numeric IS NOT DISTINCT FROM 1820,
   'la factura origen usa su tasa y resta únicamente la base de la nota de crédito');
 SELECT r.costo_mxn INTO mxn_antes FROM public.profit_por_cliente(NULL,NULL,NULL,cliente) r;
 PERFORM pg_temp.assert(mxn_antes IS NOT DISTINCT FROM 6020,'el agregado previo incluye los dos presupuestos de destino');

 PERFORM pg_temp.as_postgres();
 INSERT INTO public.embarque_consolidaciones(organization_id,origen,destino,actor,antes,motivo_documental,complementaria)
 VALUES(fx.org_a,origen_id,destino_id,fx.admin_a,'{}','Cotejo sintético de la relación complementaria.',true);
 INSERT INTO mcp_privado.consolidacion_costos
   (organization_id,origen,destino,costo_origen,costo_destino,proveedor_factura_id)
 VALUES(fx.org_a,origen_id,destino_id,base_origen,base_sustituida,compra_origen),
   (fx.org_a,origen_id,destino_id,ajuste_origen,NULL,compra_origen);
 PERFORM pg_temp.assert(NOT has_table_privilege('authenticated','mcp_privado.costos_atribuidos','SELECT')
   AND NOT has_table_privilege('anon','mcp_privado.costos_atribuidos','SELECT')
   AND NOT has_table_privilege('service_role','mcp_privado.costos_atribuidos','SELECT'), 'la proyección es privada');
 PERFORM pg_temp.assert(has_function_privilege('authenticated','public.atribucion_costos_conciliacion(uuid)','EXECUTE')
   AND NOT has_function_privilege('anon','public.atribucion_costos_conciliacion(uuid)','EXECUTE')
   AND NOT has_function_privilege('service_role','public.atribucion_costos_conciliacion(uuid)','EXECUTE'),
   'la atribución desde el navegador usa sesión personal autenticada');
 PERFORM pg_temp.assert((SELECT count(*) FROM mcp_privado.costos_atribuidos c WHERE c.embarque_id=destino_id)=3,
   'sólo sustituye el costo explícito; conserva el presupuesto equivalente independiente y el ajuste');
 PERFORM pg_temp.assert((SELECT count(*) FROM public.conceptos_costo c WHERE c.id=base_sustituida
   AND c.embarque_id=destino_id AND c.deleted_at IS NULL)=1,'el presupuesto sustituido sigue en el historial');

 PERFORM pg_temp.as_user(fx.admin_a);
 q:=public.atribucion_costos_conciliacion(destino_id);
 PERFORM pg_temp.assert((q->>'origen')::uuid IS NOT DISTINCT FROM origen_id
   AND (q->>'tcUsd')::numeric IS NOT DISTINCT FROM 17 AND q->'costosSustituidos'=jsonb_build_array(base_sustituida)
   AND q->'costosOrigen' @> jsonb_build_array(base_origen,ajuste_origen),
   'el navegador recibe exactamente el mapa, con el tipo de cambio del antecedente');
 PERFORM pg_temp.assert(public.atribucion_costos_conciliacion(origen_id) IS NULL,
   'la lectura directa del antecedente no recibe una segunda atribución');
 q:=public.pnl_financiero_embarque(origen_id);
 PERFORM pg_temp.assert(p IS NOT DISTINCT FROM q,'la lectura directa del antecedente conserva su P&L histórico');
 q:=public.pnl_financiero_embarque(destino_id);
 PERFORM pg_temp.assert((q#>>'{costo,presupuestado_mxn}')::numeric IS NOT DISTINCT FROM 3860,
   'presupuesto del destino con el origen a su TC congelado y sin duplicado');
 PERFORM pg_temp.assert((q#>>'{costo,real_mxn}')::numeric IS NOT DISTINCT FROM 3980
   AND (q#>>'{costo,pdte_pago_mxn}')::numeric IS NOT DISTINCT FROM 0 AND q->>'estado_costos' IS NOT DISTINCT FROM 'completo',
   'facturas, nota de crédito y saldo reconciliados una sola vez');
 PERFORM pg_temp.assert((SELECT r.costo_mxn FROM public.profit_por_embarque() r
   WHERE r.embarque_id=destino_id) IS NOT DISTINCT FROM 3860
   AND NOT EXISTS(SELECT FROM public.profit_por_embarque() r WHERE r.embarque_id=origen_id),
   'utilidad por embarque excluye al antecedente y conserva sus costos efectivos');
 PERFORM pg_temp.assert(EXISTS(SELECT FROM public.profit_por_cliente(NULL,NULL,NULL,cliente) r
   WHERE r.total_embarques=1 AND r.costo_mxn=3860),'agregado por cliente considera la relación una sola vez');
 SELECT jsonb_path_query_first(public.validar_cierre_embarque(destino_id),'$.checks[*] ? (@.regla == "cxp_pagada")') INTO q;
 PERFORM pg_temp.assert((q#>>'{detalle,por_moneda,0,total}')::numeric IS NOT DISTINCT FROM 220.4
   AND (q#>>'{detalle,por_moneda,0,pagado}')::numeric IS NOT DISTINCT FROM 208.8
   AND (q#>>'{detalle,por_moneda,0,notas_credito}')::numeric IS NOT DISTINCT FROM 11.6
   AND (q#>>'{detalle,por_moneda,0,saldo}')::numeric IS NOT DISTINCT FROM 0,'cierre reconcilia ambas compras, pagos y nota de crédito');

 PERFORM pg_temp.as_user(fx.admin_b);
 PERFORM pg_temp.assert(public.atribucion_costos_conciliacion(destino_id) IS NULL,
   'la atribución del navegador excluye otra organización');
 PERFORM pg_temp.assert(NOT EXISTS(SELECT FROM public.profit_por_embarque() r
   WHERE r.embarque_id IN (origen_id,destino_id)), 'reportes de otra organización no muestran la relación');
 BEGIN
   PERFORM public.pnl_financiero_embarque(destino_id);
   RAISE EXCEPTION 'Lectura de P&L fuera de la organización';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM pg_temp.as_postgres();

 a.org:=fx.org_a;
 q:=mcp_privado.conciliar_embarque(a,jsonb_build_object('embarque',destino_id));
 PERFORM pg_temp.assert((SELECT count(*) FROM jsonb_array_elements(q->'filas') r
   WHERE r->>'tipo'='liquidacion' AND r->>'id'=pago_origen::text)=1
   AND (SELECT count(*) FROM jsonb_array_elements(q->'filas') r
   WHERE r->>'tipo'='documento' AND r->>'id'=compra_origen::text)=1,
   'conciliación MCP incluye el documento y pago reales sin duplicar');
 q:=mcp_privado.columnas((SELECT e FROM public.embarques e WHERE e.id=destino_id));
 PERFORM pg_temp.assert((q#>>'{columnas,0,presupuesto}')::numeric IS NOT DISTINCT FROM 180
   AND (q#>>'{columnas,0,facturado}')::numeric IS NOT DISTINCT FROM 190
   AND (q->>'efectoCambioComprasMxn')::numeric IS NOT DISTINCT FROM 300,'lectura MCP conserva costos, facturas y paridad del origen');
 PERFORM pg_temp.assert((SELECT pf.embarque_id FROM public.proveedor_facturas pf WHERE pf.id=compra_origen) IS NOT DISTINCT FROM origen_id
   AND (SELECT pp.proveedor_factura_id FROM public.pagos_proveedor pp WHERE pp.id=pago_origen) IS NOT DISTINCT FROM compra_origen,
   'la factura y pago históricos conservan sus ids y relaciones');
END;
$prueba$;
ROLLBACK;
