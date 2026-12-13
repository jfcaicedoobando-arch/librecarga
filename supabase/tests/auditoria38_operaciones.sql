-- OPE-05 y OPE-10. Ejecutar desde la raíz del repositorio con ON_ERROR_STOP.
BEGIN;
\i supabase/tests/rls/_helpers.sql
DO $duplicar$
DECLARE
  fx record;
  cli uuid := gen_random_uuid();
  origen uuid := gen_random_uuid();
  hijo uuid := gen_random_uuid();
  secundario uuid := gen_random_uuid();
  clave uuid := gen_random_uuid();
  copia jsonb := '{"num_contenedor":"FSCU1234567","tipo_contenedor":"20GP","peso_kg":50,"volumen_m3":10,"piezas":2}';
  payload jsonb;
  creados jsonb;
  fila jsonb;
  nuevo record;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('OPE38-COPIA');
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cli,fx.org_a,'Cliente copia','ope38@example.invalid');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_servicio,tipo_carga,bl_house)
    VALUES(origen,fx.org_a,cli,'ELTQA038','Marítimo','Importación','En Tránsito','FCL','Carga General','HB-38');
  INSERT INTO public.embarque_contenedores(id,organization_id,embarque_id,numero_contenedor,tipo_contenedor,orden,peso_kg)
    VALUES(hijo,fx.org_a,origen,'MSCU1234567','40HC',1,20),(secundario,fx.org_a,origen,'PSCU1234567','20GP',2,10);
  INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,archivo) VALUES(fx.org_a,origen,'Packing List','demo.pdf');
  INSERT INTO public.conceptos_venta(organization_id,embarque_id,contenedor_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(fx.org_a,origen,secundario,'Flete hijo secundario',1,100,100,'USD');
  PERFORM pg_temp.as_user(fx.admin_a);
  payload := jsonb_build_array(copia,copia || '{"num_contenedor":"FSCU1234568"}');
  creados := public.duplicar_embarque_completo(origen,payload,clave);
  PERFORM pg_temp.assert(creados IS NOT NULL AND jsonb_array_length(creados)=2,'dos expedientes en una solicitud');
  PERFORM pg_temp.assert(creados->0->>'expediente' <> creados->1->>'expediente','folios únicos');
  PERFORM pg_temp.assert(public.duplicar_embarque_completo(origen,payload,clave) IS NOT DISTINCT FROM creados,'reintento estable');
  PERFORM pg_temp.assert((SELECT count(*) FROM public.embarques WHERE organization_id=fx.org_a)=3,'reintento sin inserciones adicionales');
  FOR fila IN SELECT * FROM jsonb_array_elements(creados) LOOP
    SELECT id, expediente, bl_house, peso_kg, piezas, contenedor INTO STRICT nuevo FROM public.embarques WHERE id=(fila->>'id')::uuid;
    PERFORM pg_temp.assert(nuevo.expediente = fila->>'expediente' AND nuevo.expediente <> 'ELTQA038','expediente retornado coincide con la copia');
    PERFORM pg_temp.assert(nuevo.bl_house IS NULL AND nuevo.peso_kg=50 AND nuevo.piezas=2,'BL por asignar y medidas capturadas');
    PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM public.embarque_contenedores WHERE embarque_id=nuevo.id
      AND orden=1 AND numero_contenedor=CASE WHEN fila=creados->0 THEN 'FSCU1234567' ELSE 'FSCU1234568' END
      AND numero_contenedor=nuevo.contenedor AND peso_kg=40),'nuevo número en cabecera y primer hijo');
    PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM public.conceptos_venta c JOIN public.embarque_contenedores e ON e.id=c.contenedor_id
      WHERE c.embarque_id=nuevo.id AND e.embarque_id=nuevo.id AND e.orden=2 AND e.numero_contenedor='' AND e.peso_kg=10),'linaje de concepto al segundo hijo');
    PERFORM pg_temp.assert(NOT EXISTS(SELECT 1 FROM public.documentos_embarque WHERE embarque_id=nuevo.id),'documentos se conservan en origen');
  END LOOP;
  PERFORM pg_temp.assert(EXISTS(SELECT 1 FROM public.documentos_embarque WHERE embarque_id=origen),'documento original disponible');
  creados:=public.duplicar_embarque_completo(origen,jsonb_build_array(copia || '{"num_contenedor":"FSCU1234569"}'),gen_random_uuid());
  PERFORM pg_temp.assert(creados IS NOT NULL AND jsonb_array_length(creados)=1,'una copia');
  PERFORM pg_temp.as_postgres();
END $duplicar$;
DO $margen$
DECLARE
  fx record;
  cliente uuid:=gen_random_uuid();
  embarque uuid:=gen_random_uuid();
  proveedor uuid:=gen_random_uuid();
  venta jsonb:='[{"descripcion":"Flete","cantidad":1,"precio_unitario":100,"total":100,"moneda":"USD","aplica_iva":false,"tipo_iva":"no_objeto"}]';
  costo jsonb;
  resultado jsonb;
  venta_id uuid;
  costo_id uuid;
  paridad text;
BEGIN
  SELECT * INTO STRICT fx FROM pg_temp.seed_org_pair('OPE38-MARGEN','gerente_operaciones');
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,fx.org_a,'Cliente margen','margen38@example.invalid');
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto) VALUES(proveedor,fx.org_a,'Agente','GastoOperativo','Otros');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_carga,tipo_cambio_usd,tipo_cambio_eur)
    VALUES(embarque,fx.org_a,cliente,'ELTQA107','Aéreo','Importación','En Tránsito','Carga General',NULL,NULL);
  costo:=jsonb_build_array(jsonb_build_object('concepto','Manejo','proveedor_nombre','Agente','proveedor_id',proveedor,'monto',1000,'moneda','MXN'));
  PERFORM pg_temp.as_user(fx.admin_a);
  FOREACH paridad IN ARRAY ARRAY[NULL::text, 'NaN', 'Infinity'] LOOP
    BEGIN
      PERFORM public.actualizar_embarque_con_contenedores(embarque,jsonb_build_object('tipo_cambio_usd',paridad),venta,costo,gen_random_uuid(),NULL,NULL);
      RAISE EXCEPTION 'Se esperaba falta de paridad válida';
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM NOT LIKE 'LC_MARGEN_TC_REQUERIDO%' THEN RAISE; END IF;
    END;
  END LOOP;
  PERFORM pg_temp.assert(NOT EXISTS(SELECT 1 FROM public.conceptos_venta WHERE embarque_id=embarque),'guarda atómica');
  resultado:=public.actualizar_embarque_con_contenedores(embarque,'{}',venta,'[]',gen_random_uuid(),NULL,NULL);
  PERFORM pg_temp.assert((resultado->>'ok') IS NOT DISTINCT FROM 'true','sólo USD sin paridad');
  SELECT id INTO STRICT venta_id FROM public.conceptos_venta WHERE embarque_id=embarque AND deleted_at IS NULL;
  venta:=jsonb_build_array(venta->0 || jsonb_build_object('id',venta_id));
  resultado:=public.actualizar_embarque_con_contenedores(embarque,'{"tipo_cambio_usd":10}',venta,costo,gen_random_uuid(),NULL,NULL);
  PERFORM pg_temp.assert((resultado->>'ok') IS NOT DISTINCT FROM 'true','operativo con margen calculable');
  SELECT id INTO STRICT costo_id FROM public.conceptos_costo WHERE embarque_id=embarque AND deleted_at IS NULL;
  costo:=jsonb_build_array(costo->0 || jsonb_build_object('id',costo_id));
  BEGIN
    PERFORM public.actualizar_embarque_completo(embarque,'{}',venta,jsonb_set(costo,'{0,moneda}','"EUR"'),gen_random_uuid());
    RAISE EXCEPTION 'Se esperaba falta de paridad EUR';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_MARGEN_TC_REQUERIDO%' THEN RAISE; END IF;
  END;
  PERFORM pg_temp.as_postgres();
  UPDATE public.embarques SET tipo_cambio_usd=NULL WHERE id=embarque;
  PERFORM pg_temp.as_user(fx.admin_a);
  resultado:=public.actualizar_embarque_completo(embarque,'{"shipper":"Cambio documental"}',venta,costo,gen_random_uuid());
  PERFORM pg_temp.assert((resultado->>'ok') IS NOT DISTINCT FROM 'true' AND EXISTS(SELECT 1 FROM public.embarques WHERE id=embarque AND
    tipo_cambio_usd IS NULL AND shipper='Cambio documental'),'edición documental histórica conserva montos y tipo de cambio');
  PERFORM pg_temp.as_postgres();
END $margen$;
ROLLBACK;
