-- Todo el dinero y la documentación de esta prueba son sintéticos.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
<<ensayo>>
DECLARE
  -- El tenant heredado está exceptuado de la unicidad histórica de BL y caja.
  empresa uuid := '00000000-0000-0000-0000-000000000001';
  empresa_ajena uuid := gen_random_uuid();
  administrador uuid := gen_random_uuid();
  operador uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  cliente_ajeno uuid := gen_random_uuid();
  origen uuid := gen_random_uuid();
  destino uuid := gen_random_uuid();
  ajeno uuid := gen_random_uuid();
  proveedor uuid := gen_random_uuid();
  categoria uuid := gen_random_uuid();
  cuenta uuid := gen_random_uuid();
  costo_origen uuid := gen_random_uuid();
  costo_adicional uuid := gen_random_uuid();
  costo_destino uuid := gen_random_uuid();
  compra uuid := gen_random_uuid();
  factura uuid := gen_random_uuid();
  pago uuid := gen_random_uuid();
  embarque uuid;
  documento uuid;
  ruta text;
  tipo text;
  huella text;
  dia date := public.fecha_negocio_mx()-20;
  sesion jsonb := jsonb_build_object('sub',administrador,'role','authenticated');
  motivo text := 'Verifiqué los BL, las asignaciones de ambas partidas y el costo duplicado.';
  mapa jsonb := jsonb_build_array(jsonb_build_object('origen',costo_origen,'destino',costo_destino),
    jsonb_build_object('origen',costo_adicional,'destino',NULL));
  vista jsonb;
  vista_vacia jsonb;
  acuse jsonb;
  foto jsonb;
  saldo numeric;
  movimientos jsonb;
  acceso public.mcp_accesos;
  vista_mcp jsonb;
BEGIN
  IF has_table_privilege('authenticated','mcp_privado.consolidacion_costos','INSERT')
    OR NOT has_function_privilege('authenticated',
      'public.consolidar_embarques_complementaria(uuid,uuid,uuid,jsonb,text,text)','EXECUTE')
    OR has_function_privilege('service_role',
      'public.consolidar_embarques_complementaria(uuid,uuid,uuid,jsonb,text,text)','EXECUTE') THEN
    RAISE EXCEPTION 'Permisos inesperados de fusión complementaria';
  END IF;
  INSERT INTO public.organizations(id,nombre)
  VALUES(empresa,'Empresa QA complementaria'),(empresa_ajena,'Empresa ajena QA') ON CONFLICT DO NOTHING;
  INSERT INTO auth.users(id,email,raw_user_meta_data)
  SELECT u,u||'@example.test','{"skip_auto_org":true}'::jsonb FROM unnest(ARRAY[administrador,operador]) u;
  INSERT INTO public.organization_members(organization_id,user_id,role)
  VALUES (empresa,administrador,'admin_org'),(empresa,operador,'coordinador_logistico');
  INSERT INTO public.user_roles(user_id,role) VALUES(administrador,'admin_org'),(operador,'admin_org') ON CONFLICT DO NOTHING;
  INSERT INTO public.clientes(id,organization_id,nombre,email)
  VALUES (cliente,empresa,'Cliente QA','qa@example.test'),(cliente_ajeno,empresa_ajena,'Cliente ajeno','otro@example.test');
  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto,origen_proveedor)
  VALUES (proveedor,empresa,'Proveedor QA','GastoOperativo','Otros','Extranjero');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre,tipo_contable)
  VALUES (categoria,empresa,'Complementaria QA','CostoDirectoEmbarque');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
  VALUES (cuenta,empresa,'Banco QA','BBVA','USD',15000,dia-3);
  INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,cliente_nombre,modo,tipo,estado,
    bl_master,bl_house,contenedor,tipo_contenedor,tipo_cambio_usd)
  VALUES (origen,empresa,'ELIMP97205',cliente,'Cliente QA','Marítimo','Importación','Por liquidar','QA-COM-MASTER','QA-COM-HOUSE','DEMO9720520','40HC',17),
    (destino,empresa,'ELIMP97264',cliente,'Cliente QA','Marítimo','Importación','Por liquidar','QA-COM-MASTER','QA-COM-HOUSE ','DEMO9720520','40HC',19),
    (ajeno,empresa_ajena,'ELIMP97264',cliente_ajeno,'Cliente QA','Marítimo','Importación','Por liquidar','QA-COM-MASTER','QA-COM-HOUSE','DEMO9720520','40HC',19);
  PERFORM set_config('request.jwt.claims',sesion::text,true);
  INSERT INTO storage.buckets(id,name,public) VALUES('documentos','documentos',false) ON CONFLICT DO NOTHING;
  FOREACH embarque IN ARRAY ARRAY[origen,destino] LOOP
    INSERT INTO public.embarque_contenedores(embarque_id,organization_id,numero_contenedor,tipo_contenedor,bl_house)
    VALUES(embarque,empresa,'DEMO9720520','40HC','QA-COM-HOUSE');
    FOREACH tipo IN ARRAY ARRAY['House','Master'] LOOP
      documento := gen_random_uuid();
      huella := md5(tipo);
      ruta := format('embarques/%s/%s/%s-%s.pdf',embarque,documento,left(huella,12),tipo);
      INSERT INTO storage.objects(bucket_id,name,metadata,owner)
      VALUES('documentos',ruta,jsonb_build_object('eTag',huella,'size',1234,'mimetype','application/pdf'),administrador);
      INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
      VALUES(documento,empresa,embarque,format('Bill of Lading (BL %s)',tipo),'Recibido',ruta);
    END LOOP;
  END LOOP;
  INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,proveedor_nombre,concepto,monto,moneda)
  VALUES(costo_origen,empresa,origen,proveedor,'Proveedor QA','Flete',500,'USD'),
    (costo_adicional,empresa,origen,proveedor,'Proveedor QA','Maniobras',100,'USD'),
    (costo_destino,empresa,destino,proveedor,'Proveedor QA','Flete',490,'USD');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,folio_proveedor,
    categoria_presupuesto_id,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,embarque_id,archivo_pdf_url)
  VALUES(compra,empresa,proveedor,'Proveedor QA','QA-FACT-COM',categoria,'USD',18,600,0,600,
    'Vigente','pendiente',dia,origen,'qa-compra.pdf');
  INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto,cantidad,descripcion)
  VALUES (empresa,compra,costo_origen,500,1,'Flete'),(empresa,compra,costo_adicional,100,1,'Maniobras');
  PERFORM public.aprobar_factura_proveedor(compra,true,NULL,(SELECT updated_at FROM public.proveedor_facturas WHERE id=compra));
  PERFORM public.registrar_pago_proveedor_atomico(compra,dia+1,600,'USD','Transferencia internacional',
    '',cuenta,'Orden de laboratorio',18,NULL,gen_random_uuid());
  INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,origen) VALUES(dia,19,'manual') ON CONFLICT DO NOTHING;
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,embarque_id,numero,subtotal,iva,total,moneda,
    tipo_cambio,estado,fecha_emision,fecha_vencimiento)
  VALUES(factura,empresa,cliente,'Cliente QA',destino,'QA-VENTA-COM',1000,0,1000,'USD',19,'Emitida',dia,dia+15);
  INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
    monto_aplicado_factura,forma_pago,estado_rep)
  VALUES(pago,empresa,factura,dia+2,1000,'USD',19,1000,'03','NoAplica');
  FOREACH embarque IN ARRAY ARRAY[origen,destino] LOOP
    IF EXISTS(SELECT FROM public.embarques e WHERE e.id=embarque AND e.estado<>'Cerrado') THEN
      PERFORM public.forzar_cierre_embarque(embarque,'FORZAR CIERRE');
    END IF;
  END LOOP;
  foto := public._ag18_foto(empresa,ARRAY[origen,destino],ARRAY[compra]);
  saldo := public.saldo_cuenta_bancaria(cuenta);
  SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) INTO movimientos
  FROM public.bbva_movimientos m WHERE m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta;
  acceso.org := empresa;
  acceso.perfil := jsonb_build_object('rol','admin_org');
  vista_mcp := mcp_privado.previsualizar_fusion(acceso,jsonb_build_object('origen',origen,'destino',destino));
  IF vista_mcp->>'modalidad' IS DISTINCT FROM 'complementaria' OR vista_mcp->>'apto' IS DISTINCT FROM 'false'
    OR jsonb_array_length(vista_mcp->'costosOrigen') IS DISTINCT FROM 2
    OR jsonb_array_length(vista_mcp->'costosDestino') IS DISTINCT FROM 1 THEN
    RAISE EXCEPTION 'MCP debe mostrar los costos para que el administrador pueda preparar el mapa %',vista_mcp;
  END IF;
  vista_mcp := mcp_privado.previsualizar_fusion(acceso,jsonb_build_object('origen',origen,'destino',destino,'costos',mapa));
  IF vista_mcp->>'apto' IS DISTINCT FROM 'true' OR vista_mcp ?| ARRAY['antes','comprasIds'] THEN
    RAISE EXCEPTION 'MCP no devolvió la misma revisión o expuso su fotografía privada';
  END IF;
  SET LOCAL ROLE authenticated;

  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',operador,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.previsualizar_consolidacion_complementaria(empresa,origen,destino,mapa);
    RAISE EXCEPTION 'Un operador leyó la vista de atribución';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims',sesion::text,true);
  BEGIN
    PERFORM public.previsualizar_consolidacion_complementaria(empresa,origen,ajeno,mapa);
    RAISE EXCEPTION 'Se autorizó una fusión entre empresas';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;
  vista_vacia := public.previsualizar_consolidacion_complementaria(empresa,origen,destino);
  IF vista_vacia->>'apto' IS DISTINCT FROM 'false' OR vista_vacia ? 'antes' OR vista_vacia ? 'comprasIds'
    OR jsonb_array_length(vista_vacia->'costosOrigen')<>2 OR jsonb_array_length(vista_vacia->'costosDestino')<>1 THEN
    RAISE EXCEPTION 'La propuesta sin decisiones no muestra la evidencia esperada %',vista_vacia;
  END IF;
  IF public.previsualizar_consolidacion_complementaria(empresa,origen,destino,
    jsonb_build_array(jsonb_build_object('origen',costo_origen,'destino',NULL),
      jsonb_build_object('origen',costo_adicional,'destino',NULL)))->>'apto' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION 'Se dejó activo un presupuesto duplicado';
  END IF;
  vista := public.previsualizar_consolidacion_complementaria(empresa,origen,destino,mapa);
  IF vista->>'apto' IS DISTINCT FROM 'true' OR vista->>'revision' IS NULL
    OR vista_mcp->>'revision' IS DISTINCT FROM vista->>'revision' THEN
    RAISE EXCEPTION 'No se pudo revisar el par complementario %',vista;
  END IF;
  BEGIN
    PERFORM public.consolidar_embarques_complementaria(empresa,origen,destino,mapa,repeat('a',64),motivo);
    RAISE EXCEPTION 'Se aceptó una revisión obsoleta';
  EXCEPTION WHEN serialization_failure THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_REVISION:%' THEN RAISE; END IF;
  END;
  acuse := public.consolidar_embarques_complementaria(empresa,origen,destino,mapa,vista->>'revision',motivo);
  IF acuse->>'modalidad' IS DISTINCT FROM 'complementaria' OR acuse->'costos' IS DISTINCT FROM vista->'costos'
    OR public.embarque_consolidacion(empresa,origen)->>'modalidad' IS DISTINCT FROM 'complementaria'
    OR public.consolidar_embarques_complementaria(empresa,origen,destino,mapa,vista->>'revision',motivo)
      IS DISTINCT FROM acuse THEN
    RAISE EXCEPTION 'La relación aprobada no se recupera con la misma decisión';
  END IF;
  SET LOCAL ROLE postgres;
  IF (SELECT count(*) FROM mcp_privado.consolidacion_costos m WHERE m.organization_id=empresa
    AND m.origen=ensayo.origen AND m.destino=ensayo.destino AND m.proveedor_factura_id=compra)<>2
    OR NOT EXISTS(SELECT FROM mcp_privado.consolidacion_costos m WHERE m.costo_origen=ensayo.costo_origen
       AND m.costo_destino=ensayo.costo_destino)
    OR public._ag18_foto(empresa,ARRAY[origen,destino],ARRAY[compra]) IS DISTINCT FROM foto
    OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo
    OR (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM public.bbva_movimientos m
        WHERE m.organization_id=empresa AND m.cuenta_bancaria_id=cuenta) IS DISTINCT FROM movimientos
    OR NOT EXISTS(SELECT FROM public.pagos_factura p WHERE p.id=pago AND p.factura_id=factura AND p.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'La atribución alteró registros de origen o movimientos de dinero';
  END IF;
  BEGIN
    UPDATE public.conceptos_costo SET monto=monto+1 WHERE id=costo_destino;
    RAISE EXCEPTION 'Se permitió alterar el presupuesto sustituido';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_COSTO_PROTEGIDO:%' THEN RAISE; END IF;
  END;
  BEGIN
    UPDATE public.embarques SET tipo_cambio_usd=tipo_cambio_usd+1 WHERE id=origen;
    RAISE EXCEPTION 'Se permitió alterar el TC de origen';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_COSTO_PROTEGIDO:%' THEN RAISE; END IF;
  END;
END;
$prueba$;
ROLLBACK;
