-- Prueba transaccional con identidades, documentos y dinero sintéticos.
BEGIN;
SET LOCAL ROLE postgres;

DO $prueba$
<<ensayo>>
DECLARE
  -- El índice histórico exceptúa este tenant de datos heredados. La base
  -- desechable sólo recibe filas sintéticas en esta transacción reversible.
  empresa uuid := '00000000-0000-0000-0000-000000000001';
  otra_empresa uuid := gen_random_uuid();
  administrador uuid := gen_random_uuid();
  operador uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  otro_cliente uuid := gen_random_uuid();
  origen uuid := gen_random_uuid();
  destino uuid := gen_random_uuid();
  embarque_ajeno uuid := gen_random_uuid();
  proforma_origen uuid := gen_random_uuid();
  proforma_destino uuid := gen_random_uuid();
  factura uuid := gen_random_uuid();
  pago uuid := gen_random_uuid();
  comision uuid := gen_random_uuid();
  documento uuid;
  embarque uuid;
  proforma uuid;
  tipo_documento text;
  huella text;
  ruta text;
  ruta_master_origen text;
  dia date := public.fecha_negocio_mx() - 30;
  sesion_admin text := jsonb_build_object('sub', administrador, 'role', 'authenticated')::text;
  motivo text := 'La reservación QA-BOOKING y el BL QA-MASTER identifican la misma operación. Cotejé ambos PDF.';
  operador_reporte text := 'Operación QA '||gen_random_uuid();
  vista jsonb;
  vista_despues jsonb;
  resultado jsonb;
  stats jsonb;
  auditoria jsonb;
  antes jsonb;
  despues jsonb;
  relacionado jsonb;
BEGIN
  INSERT INTO public.organizations(id,nombre)
  VALUES(empresa,'Prueba fusión documental'),(otra_empresa,'Otra empresa de prueba') ON CONFLICT DO NOTHING;
  INSERT INTO auth.users(id,email,raw_user_meta_data)
  SELECT u,u||'@example.test','{"skip_auto_org":true}'::jsonb FROM unnest(ARRAY[administrador,operador]) AS u;
  INSERT INTO public.organization_members(organization_id,user_id,role)
  VALUES(empresa,administrador,'admin_org'),(empresa,operador,'coordinador_logistico');
  -- El rol global no concede los permisos de administrador de la empresa.
  INSERT INTO public.user_roles(user_id,role)
  VALUES(administrador,'admin_org'),(operador,'admin_org') ON CONFLICT DO NOTHING;
  INSERT INTO public.clientes(id,organization_id,nombre,email)
  VALUES(cliente,empresa,'Cliente de prueba','cliente@example.test'),
        (otro_cliente,otra_empresa,'Cliente ajeno','otro@example.test');
  INSERT INTO public.embarques
    (id,organization_id,expediente,cliente_id,cliente_nombre,modo,tipo,estado,bl_master,bl_house,contenedor,tipo_contenedor,tipo_cambio_usd,operador,facturado_historico)
  VALUES
    (origen,empresa,'ELIMP98140',cliente,'Cliente de prueba','Marítimo','Importación','Por liquidar','QA-BOOKING','QA-HOUSE','DEMO9814039','40HC',17,operador_reporte,true),
    (destino,empresa,'ELIMP98222',cliente,'Cliente de prueba','Marítimo','Importación','Por liquidar','QA-MASTER','QA-HOUSE','DEMO9814039','40HC',17,operador_reporte,false),
    (embarque_ajeno,otra_empresa,'ELIMP98140',otro_cliente,'Cliente ajeno','Marítimo','Importación','Cerrado','QA-BOOKING','QA-HOUSE','DEMO9814039','40HC',17,'Operación ajena',false);
  PERFORM set_config('request.jwt.claims',sesion_admin,true);
  INSERT INTO storage.buckets(id,name,public) VALUES('documentos','documentos',false) ON CONFLICT DO NOTHING;
  FOREACH embarque IN ARRAY ARRAY[origen,destino] LOOP
    INSERT INTO public.embarque_contenedores(embarque_id,organization_id,numero_contenedor,tipo_contenedor,bl_house)
    VALUES(embarque,empresa,'DEMO9814039','40HC','QA-HOUSE');
    FOREACH tipo_documento IN ARRAY ARRAY['House','Master'] LOOP
      documento := gen_random_uuid();
      huella := md5(tipo_documento);
      ruta := format('embarques/%s/%s/%s-%s.pdf',embarque,documento,left(huella,12),tipo_documento);
      INSERT INTO storage.objects(bucket_id,name,metadata,owner)
      VALUES('documentos',ruta,jsonb_build_object('eTag',to_jsonb(huella)::text,'size',2719,'mimetype','application/pdf'),administrador);
      INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
      VALUES(documento,empresa,embarque,format('Bill of Lading (BL %s)',tipo_documento),'Recibido',ruta);
      IF embarque=origen AND tipo_documento='Master' THEN ruta_master_origen := ruta; END IF;
    END LOOP;
    proforma := CASE WHEN embarque=origen THEN proforma_origen ELSE proforma_destino END;
    INSERT INTO public.proformas
      (id,numero,embarque_id,cliente_id,cliente_nombre,organization_id,expediente,subtotal_usd,iva_usd,total_usd,estado_proforma,estado_cliente,folio_factura_externa,fecha_facturacion)
    SELECT proforma,'PRO-QA-'||left(proforma::text,8),embarque,cliente,'Cliente de prueba',empresa,e.expediente,3285,20,3305,'facturada','aceptada','838',dia
    FROM public.embarques e WHERE e.id=embarque;
    INSERT INTO public.conceptos_venta
      (organization_id,embarque_id,proforma_id,descripcion,cantidad,precio_unitario,total,moneda,estado_facturacion)
    VALUES(empresa,embarque,proforma,'Flete de prueba',1,3285,3285,'USD','facturado');
    INSERT INTO public.conceptos_costo(organization_id,embarque_id,concepto,proveedor_nombre,monto,moneda,estado_liquidacion)
    VALUES(empresa,embarque,'Flete de prueba','Proveedor de prueba',2753,'USD','Pendiente');
  END LOOP;
  INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,origen) VALUES(dia,17,'manual') ON CONFLICT DO NOTHING;
  INSERT INTO public.facturas
    (id,organization_id,cliente_id,cliente_nombre,embarque_id,proforma_id,numero,subtotal,iva,total,moneda,tipo_cambio,estado,fecha_emision,fecha_vencimiento)
  VALUES(factura,empresa,cliente,'Cliente de prueba',destino,proforma_destino,'838',3285,20,3305,'USD',17,'Emitida',dia,dia+7);
  INSERT INTO public.pagos_factura
    (id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,monto_aplicado_factura,forma_pago,estado_rep)
  VALUES(pago,empresa,factura,dia+2,3305,'USD',17,3305,'03','NoAplica');
  INSERT INTO public.comisiones_devengadas
    (id,organization_id,pago_factura_id,embarque_id,factura_id,vendedora_id,monto_cobrado_mxn,utilidad_prorrateada_mxn,porcentaje_aplicado,comision_mxn,estado)
  VALUES(comision,empresa,pago,destino,factura,operador,56185,9000,10,900,'Devengada')
  ON CONFLICT DO NOTHING;
  -- Conserva la comisión real del fixture si el trigger de cobro ya la creó.
  SELECT id INTO STRICT comision FROM public.comisiones_devengadas
  WHERE organization_id=empresa AND pago_factura_id=pago AND embarque_id=destino AND deleted_at IS NULL;
  FOREACH embarque IN ARRAY ARRAY[origen,destino] LOOP
    IF EXISTS(SELECT FROM public.embarques e WHERE e.id=embarque AND e.estado<>'Cerrado') THEN
      PERFORM public.forzar_cierre_embarque(embarque,'FORZAR CIERRE');
    END IF;
  END LOOP;
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
  VALUES(empresa,'AAA010101AAA',dia-40,'paused',true,'prueba','ensayo',false,false) ON CONFLICT DO NOTHING;
  -- Fin de la preparación sintética.

  IF NOT has_function_privilege('authenticated','public.previsualizar_consolidacion_documental(uuid,uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('authenticated','public.consolidar_embarques_documental(uuid,uuid,uuid,text,text)','EXECUTE')
     OR EXISTS (
       SELECT FROM unnest(ARRAY['anon','service_role']) AS rol
       WHERE has_function_privilege(rol,'public.previsualizar_consolidacion_documental(uuid,uuid,uuid)','EXECUTE')
          OR has_function_privilege(rol,'public.consolidar_embarques_documental(uuid,uuid,uuid,text,text)','EXECUTE')
     )
     OR has_function_privilege('authenticated','public._consolidacion_documental_vista(uuid,uuid,uuid)','EXECUTE')
     OR has_table_privilege('authenticated','public.embarque_consolidaciones','INSERT') THEN
    RAISE EXCEPTION 'Permisos directos de fusión documental incorrectos';
  END IF;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',operador,'role','authenticated')::text,true);
  BEGIN
    PERFORM public.previsualizar_consolidacion_documental(empresa,origen,destino);
    RAISE EXCEPTION 'El operador leyó la vista previa financiera';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.consolidar_embarques_documental(empresa,origen,destino,repeat('1',64),motivo);
    RAISE EXCEPTION 'El operador ejecutó una fusión';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims',sesion_admin,true);
  BEGIN
    PERFORM public.previsualizar_consolidacion_documental(otra_empresa,embarque_ajeno,destino);
    RAISE EXCEPTION 'Vista previa de otra empresa';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.previsualizar_consolidacion_documental(empresa,embarque_ajeno,destino);
    RAISE EXCEPTION 'Origen de otra empresa';
  EXCEPTION WHEN insufficient_privilege THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_ACCESO:%' THEN RAISE; END IF;
  END;

  vista := public.previsualizar_consolidacion_documental(empresa,origen,destino);
  IF vista->>'apto' IS DISTINCT FROM 'true' OR nullif(vista->>'revision','') IS NULL
     OR vista->>'factura' IS DISTINCT FROM '838' OR vista->>'moneda' IS DISTINCT FROM 'USD'
     OR (vista->>'importe')::numeric IS DISTINCT FROM 3305
     OR vista#>>'{origen,master}' IS DISTINCT FROM 'QA-BOOKING'
     OR vista#>>'{destino,master}' IS DISTINCT FROM 'QA-MASTER' THEN
    RAISE EXCEPTION 'Vista previa incorrecta %',vista;
  END IF;
  SELECT a INTO stats FROM jsonb_array_elements(public.operaciones_stats()->'operadores') a WHERE a->>'nombre'=operador_reporte;
  IF (SELECT count(*) FROM public.profit_por_embarque() a WHERE a.embarque_id IN (origen,destino)) <> 2
      OR (SELECT a.total_embarques FROM public.profit_por_cliente(NULL,NULL,NULL,cliente) a) IS DISTINCT FROM 2
      OR stats#>>'{desgloseEstados,Cerrado}' IS DISTINCT FROM '2' THEN
    RAISE EXCEPTION 'La prueba necesita ambos expedientes en los reportes previos';
  END IF;
  auditoria := public.auditoria_embarques_org(empresa);
  IF NOT EXISTS(SELECT FROM jsonb_array_elements(auditoria->'hallazgos') a WHERE a->>'embarque_id'=origen::text) THEN
    RAISE EXCEPTION 'El expediente de origen debe aparecer en la auditoría previa';
  END IF;

  BEGIN
    PERFORM public.consolidar_embarques_documental(empresa,origen,destino,repeat('1',64),motivo);
    RAISE EXCEPTION 'Se aceptó una revisión ajena';
  EXCEPTION WHEN serialization_failure THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_REVISION:%' THEN RAISE; END IF;
  END;
  BEGIN
    PERFORM public.consolidar_embarques_documental(empresa,origen,destino,vista->>'revision','Verifiqué los documentos de transporte.');
    RAISE EXCEPTION 'Se aceptaron valores distintos de Master sin identificarlos en el motivo';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_DATOS:%' THEN RAISE; END IF;
  END;
  BEGIN
    SET LOCAL ROLE postgres;
    UPDATE storage.objects SET metadata=metadata||jsonb_build_object('size',2718)
    WHERE bucket_id='documentos' AND name=ruta_master_origen;
    SET LOCAL ROLE authenticated;
    vista_despues := public.previsualizar_consolidacion_documental(empresa,origen,destino);
    IF vista_despues->>'apto' IS DISTINCT FROM 'false' OR jsonb_array_length(vista_despues->'bloqueos') < 1 THEN
      RAISE EXCEPTION 'Se aceptaron adjuntos distintos %',vista_despues;
    END IF;
    PERFORM public.consolidar_embarques_documental(empresa,origen,destino,vista->>'revision',motivo);
    RAISE EXCEPTION 'Se aceptó un adjunto alterado tras la vista previa';
  EXCEPTION WHEN check_violation OR serialization_failure THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_BLOQUEADA:%' AND SQLERRM NOT LIKE 'LC_FUSION_REVISION:%' THEN RAISE; END IF;
  END;
  BEGIN
    SET LOCAL ROLE postgres;
    INSERT INTO public.factura_embarques(factura_id,embarque_id,organization_id,activa)
    VALUES(factura,origen,empresa,true);
    SET LOCAL ROLE authenticated;
    IF public.previsualizar_consolidacion_documental(empresa,origen,destino)->>'apto' IS DISTINCT FROM 'false' THEN
      RAISE EXCEPTION 'Se omitió una liga indirecta de CxC';
    END IF;
    PERFORM public.consolidar_embarques_documental(empresa,origen,destino,vista->>'revision',motivo);
    RAISE EXCEPTION 'Se aceptó una liga indirecta de CxC';
  EXCEPTION WHEN check_violation OR serialization_failure THEN
    IF SQLERRM NOT LIKE 'LC_FUSION_BLOQUEADA:%' AND SQLERRM NOT LIKE 'LC_FUSION_REVISION:%' THEN RAISE; END IF;
  END;
  SET LOCAL ROLE postgres;
  IF EXISTS(SELECT FROM public.embarque_consolidaciones c WHERE c.organization_id=empresa
       AND c.origen IN (ensayo.origen,ensayo.destino)) THEN
    RAISE EXCEPTION 'Un intento rechazado dejó un vínculo';
  END IF;
  antes := jsonb_build_object(
    'embarques',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.embarques e WHERE e.id IN (origen,destino)),
    'documentos',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM public.documentos_embarque d WHERE d.embarque_id IN (origen,destino)),
    'costos',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_costo c WHERE c.embarque_id IN (ensayo.origen,ensayo.destino)),
    'ventas',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_venta c WHERE c.embarque_id IN (ensayo.origen,ensayo.destino)),
    'proformas',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.proformas p WHERE p.id IN (proforma_origen,proforma_destino)),
    'factura',(SELECT to_jsonb(f) FROM public.facturas f WHERE f.id=factura),
    'cobros',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pagos_factura p WHERE p.factura_id=factura),
    'comision',(SELECT to_jsonb(c) FROM public.comisiones_devengadas c WHERE c.id=comision),
    'puente',(SELECT to_jsonb(c) FROM public.lp_connections c WHERE c.org=empresa)
  );

  SET LOCAL ROLE authenticated;
  resultado := public.consolidar_embarques_documental(empresa,origen,destino,vista->>'revision',motivo);
  IF resultado->>'modalidad' IS DISTINCT FROM 'documental' OR resultado#>>'{origen,id}' IS DISTINCT FROM origen::text
     OR resultado#>>'{destino,id}' IS DISTINCT FROM destino::text THEN
    RAISE EXCEPTION 'Acuse incorrecto %',resultado;
  END IF;
  relacionado := public.embarque_consolidacion(empresa,origen);
  IF relacionado#>>'{destino,id}' IS DISTINCT FROM destino::text
     OR public.embarque_consolidacion(empresa,destino)#>>'{origen,id}' IS DISTINCT FROM origen::text THEN
    RAISE EXCEPTION 'Los dos expedientes no muestran la misma relación';
  END IF;
  SELECT a INTO stats FROM jsonb_array_elements(public.operaciones_stats()->'operadores') a WHERE a->>'nombre'=operador_reporte;
  IF stats#>>'{desgloseEstados,Cerrado}' IS DISTINCT FROM '1'
     OR stats#>>'{embarquesPorEstado,Cerrado,items,0,id}' IS DISTINCT FROM destino::text
     OR (SELECT a.total_embarques FROM public.profit_por_cliente(NULL,NULL,NULL,cliente) a) IS DISTINCT FROM 1
     OR EXISTS(SELECT FROM public.profit_por_embarque() a WHERE a.embarque_id=origen)
     OR NOT EXISTS(SELECT FROM public.profit_por_embarque() a WHERE a.embarque_id=destino) THEN
    RAISE EXCEPTION 'La fusión dejó un duplicado en un reporte';
  END IF;
  auditoria := public.auditoria_embarques_org(empresa);
  IF EXISTS(SELECT FROM jsonb_array_elements(auditoria->'hallazgos') a WHERE a->>'embarque_id'=origen::text) THEN
    RAISE EXCEPTION 'La fusión dejó un duplicado en auditoría';
  END IF;
  vista_despues := public.previsualizar_consolidacion_documental(empresa,origen,destino);
  IF vista_despues->>'consolidado' IS DISTINCT FROM 'true' THEN
    RAISE EXCEPTION 'La vista previa perdió una fusión existente';
  END IF;
  IF public.consolidar_embarques_documental(empresa,origen,destino,vista->>'revision',motivo) IS DISTINCT FROM resultado THEN
    RAISE EXCEPTION 'El reintento no devolvió el mismo acuse';
  END IF;
  BEGIN
    PERFORM public.reabrir_embarque(origen,NULL,'Intento de reapertura del antecedente',gen_random_uuid());
    RAISE EXCEPTION 'Se reabrió el origen consolidado';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_EMBARQUE_CONSOLIDADO:%' THEN RAISE; END IF;
  END;

  SET LOCAL ROLE postgres;
  BEGIN
    UPDATE public.documentos_embarque d SET notas='Edición posterior' WHERE d.archivo=ruta_master_origen;
    RAISE EXCEPTION 'Se modificó el Master del antecedente';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_EMBARQUE_CONSOLIDADO:%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO public.factura_embarques(factura_id,embarque_id,organization_id,activa)
    VALUES(factura,origen,empresa,true);
    RAISE EXCEPTION 'Se creó un vínculo financiero en el antecedente';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE 'LC_EMBARQUE_CONSOLIDADO:%' THEN RAISE; END IF;
  END;
  despues := jsonb_build_object(
    'embarques',(SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM public.embarques e WHERE e.id IN (origen,destino)),
    'documentos',(SELECT jsonb_agg(to_jsonb(d) ORDER BY d.id) FROM public.documentos_embarque d WHERE d.embarque_id IN (origen,destino)),
    'costos',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_costo c WHERE c.embarque_id IN (ensayo.origen,ensayo.destino)),
    'ventas',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.conceptos_venta c WHERE c.embarque_id IN (ensayo.origen,ensayo.destino)),
    'proformas',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.proformas p WHERE p.id IN (proforma_origen,proforma_destino)),
    'factura',(SELECT to_jsonb(f) FROM public.facturas f WHERE f.id=factura),
    'cobros',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.id) FROM public.pagos_factura p WHERE p.factura_id=factura),
    'comision',(SELECT to_jsonb(c) FROM public.comisiones_devengadas c WHERE c.id=comision),
    'puente',(SELECT to_jsonb(c) FROM public.lp_connections c WHERE c.org=empresa)
  );
  IF despues IS DISTINCT FROM antes THEN
    RAISE EXCEPTION 'Cambió un registro que debía preservarse';
  END IF;
  IF (SELECT count(*) FROM public.embarque_consolidaciones c WHERE c.organization_id=empresa
        AND c.origen IN (ensayo.origen,ensayo.destino)) <> 1
     OR NOT EXISTS(SELECT FROM public.embarque_consolidaciones c
          WHERE c.organization_id=empresa AND c.origen=ensayo.origen AND c.destino=ensayo.destino
            AND c.actor=administrador AND c.solicitud IS NULL AND c.motivo_documental=motivo
            AND jsonb_typeof(c.antes)='object')
     OR (SELECT count(*) FROM public.bitacora_actividad a WHERE a.organization_id=empresa
           AND a.entidad_id IN (origen,destino) AND a.usuario_id=administrador
           AND a.accion='consolidacion_documental_embarques') <> 2 THEN
    RAISE EXCEPTION 'Falta el antecedente documental o su bitácora';
  END IF;
  RAISE NOTICE 'Fusión documental comprobada con evidencia, roles, revisión, conservación y reportes';
END
$prueba$;

ROLLBACK;
