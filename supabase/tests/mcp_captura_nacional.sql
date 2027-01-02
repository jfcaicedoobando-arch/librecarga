-- Datos sintéticos. Una compra no fiscal y su aprobación son dos decisiones.
BEGIN;
SET LOCAL statement_timeout='45s';
-- El PDF puede llegar después de una vista válida. Probar el mismo filtro
-- durante el alta y la primera aprobación, sin compartir filas entre casos.
CREATE FUNCTION pg_temp.buzon_351(llave text, datos jsonb, solicitud jsonb, decision jsonb)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE muestra record; vista jsonb; archivo uuid;
BEGIN
 FOR muestra IN SELECT * FROM (VALUES
    (60, 'USD', NULL, NULL, true),
    (NULL, NULL, 60, 'USD', true),
    (60, 'USD', 59, 'MXN', true),
    (59, 'MXN', 60, 'USD', true),
    (60, 'MXN', 59, 'USD', false),
    (59, 'USD', 60, 'MXN', false),
    (NULL, NULL, NULL, NULL, false)
 ) AS t(declarado,moneda,detectado,divisa,bloquear) LOOP
  BEGIN
   archivo:=gen_random_uuid();
   INSERT INTO public.embarque_facturas_entrantes(organization_id,embarque_id,proveedor_id,archivo_path,
     archivo_hash,nombre_archivo,estado,monto_declarado,moneda_declarada,total_detectado,moneda_detectada)
   SELECT e.organization_id,e.id,(datos->>'proveedor')::uuid,'pruebas/'||archivo||'.pdf',
     archivo::text,'soporte.pdf','por_capturar',muestra.declarado,muestra.moneda,muestra.detectado,muestra.divisa
   FROM public.embarques e WHERE e.id=(datos->>'embarque')::uuid;
   vista:=public.mcp_operacion_embarque(llave,NULL,'preparar',solicitud||jsonb_build_object('clave',gen_random_uuid()));
   IF (vista->'bloqueos'?'revisar_buzon') IS DISTINCT FROM muestra.bloquear
      OR (vista->>'elegible')::boolean IS DISTINCT FROM (NOT muestra.bloquear)
   THEN RAISE EXCEPTION 'Buzón incorrecto en % para %: %',solicitud->>'accion',muestra,vista; END IF;
   IF muestra.bloquear THEN
     BEGIN
       PERFORM public.mcp_operacion_embarque(llave,NULL,solicitud->>'accion',decision);
       RAISE EXCEPTION 'La autorización anterior ignoró el PDF pendiente';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
   END IF;
   RAISE SQLSTATE 'ZX001';
  EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 END LOOP;
END $$;
DO $probar$
<<caso>>
DECLARE
 org uuid:=gen_random_uuid(); usuario uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid(); embarque uuid:=gen_random_uuid(); costo uuid:=gen_random_uuid();
 categoria uuid:=gen_random_uuid(); documento uuid:=gen_random_uuid(); acceso uuid:=gen_random_uuid();
 fecha date:=date '2026-08-03'; huella text:=encode(sha256(convert_to(acceso::text,'UTF8')),'hex');
 credencial text:=jsonb_build_object('role','authenticated','sub',usuario)::text;
 servicio text:='{"role":"service_role"}'; ruta text:='embarques/'||embarque||'/'||documento||'/aviso.pdf';
 banco uuid:=gen_random_uuid(); compra uuid; inicial jsonb; datos jsonb; permisos jsonb; vista jsonb; decision jsonb; resultado jsonb;
 aprobacion jsonb; anterior jsonb; bloqueada jsonb; comprobante jsonb;
BEGIN
 IF has_function_privilege('authenticated','mcp_privado.vista_captura(public.embarques,jsonb)','execute')
    OR has_function_privilege('anon','mcp_privado.ejecutar_captura(mcp_privado.operaciones_embarque)','execute')
    OR has_function_privilege('service_role','mcp_privado.ejecutar_captura(mcp_privado.operaciones_embarque)','execute')
 THEN RAISE EXCEPTION 'No delegar los motores privados'; END IF;
 INSERT INTO public.organizations(id,nombre,rfc) VALUES(org,'Empresa ficticia nacional','AAA010101AAA');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 VALUES(usuario,usuario||'@nacional.example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,usuario,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(usuario,'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(org,'AAA010101AAA',fecha-14,'paused',true,org::text,'local-sintetico',false,false);
 PERFORM set_config('request.jwt.claims',credencial,true);
 INSERT INTO public.clientes(id,organization_id,nombre,email,sin_comision)
 VALUES(cliente,org,'Cliente de prueba','cliente@nacional.example.test',true);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor,dias_credito)
 VALUES(proveedor,org,'Proveedor de prueba','Logistico','Naviera','Nacional',7);
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Partida de prueba');
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,tipo_servicio,estado,tipo_cambio_usd,bl_master)
 VALUES(embarque,org,cliente,'DEMO-2026-0351','Marítimo','Importación','LCL','EIR',18,'TEST-BL-351');
 INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,moneda,monto)
 VALUES(costo,org,embarque,proveedor,'Manejo nacional','USD',60);
 INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
 VALUES(documento,org,embarque,'Otros','Validado',ruta);
 INSERT INTO storage.objects(bucket_id,name,metadata) VALUES('documentos',ruta,'{"size":123,"eTag":"original"}');
 INSERT INTO public.mcp_accesos(id,org,persona,perfil,preparar,huella,vence)
 VALUES(acceso,org,usuario,public._mcp_perfil(org,usuario),true,huella,clock_timestamp()+interval '1 hour');
 permisos:=public.configurar_operaciones_mcp(acceso,ARRAY['reaprobar']);
 PERFORM set_config('request.jwt.claims',servicio,true);
 datos:=jsonb_build_object('accion','capturar_nacional','clave',gen_random_uuid(),'embarque',embarque,
    'proveedor',proveedor,'costo',costo,'categoria',categoria,'fecha',fecha,'moneda','USD','tipoCambio','18',
    'cantidad',5,'unitario','12.00','referencia','NF-351','origen','inferencia','soporte','TEST-BL-351',
    'motivo','Estimación de cinco servicios sobre la referencia del embarque.');
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',datos);
   RAISE EXCEPTION 'Reaprobar habilitó la captura';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',credencial,true);
 permisos:=public.configurar_operaciones_mcp(acceso,ARRAY['capturar_nacional'],(permisos->>'revision')::uuid);
 PERFORM set_config('request.jwt.claims',servicio,true);
 inicial:=public.mcp_operacion_embarque(huella,NULL,'insumos_compra',jsonb_build_object('embarque',embarque));
 IF inicial#>>'{documentos,0,id}' IS DISTINCT FROM documento::text OR inicial::text LIKE '%aviso.pdf%'
    OR NOT inicial->'categorias' @> jsonb_build_array(jsonb_build_object('id',categoria))
 THEN RAISE EXCEPTION 'Referencia de expediente incorrecta'; END IF;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object('uuid_fiscal',gen_random_uuid()));
   RAISE EXCEPTION 'Aceptó un CFDI en captura no fiscal';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_DATOS' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object('categoria',gen_random_uuid()));
   RAISE EXCEPTION 'Aceptó una categoría ajena';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid(),'moneda','MXN'));
 IF bloqueada->>'elegible' IS DISTINCT FROM 'false' OR NOT bloqueada->'bloqueos'?'costo_incompatible'
 THEN RAISE EXCEPTION 'Moneda incompatible'; END IF;
 bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid(),'soporte','AJENO'));
 IF NOT bloqueada->'bloqueos'?'soporte_no_verificado' THEN RAISE EXCEPTION 'Sin BL verificable'; END IF;
 BEGIN
   UPDATE public.lp_connections x SET suspended=true WHERE x.org=caso.org;
   SELECT mcp_privado.vista_captura(e,datos) INTO bloqueada FROM public.embarques e WHERE e.id=embarque;
   IF NOT bloqueada->'bloqueos'?'pausa_requerida' THEN RAISE EXCEPTION 'No comprobó la suspensión'; END IF;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',datos);
   RAISE EXCEPTION 'Captura con conexión suspendida';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.proveedores SET estado_alta='provisional' WHERE id=proveedor;
   bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos);
   IF NOT bloqueada->'bloqueos'?'proveedor_incompatible' THEN RAISE EXCEPTION 'Proveedor provisional'; END IF;
   RAISE SQLSTATE 'ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 BEGIN
   INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
   VALUES(org,'contabilidad','cierre_periodo_fecha',to_jsonb(fecha));
   bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos);
   IF NOT bloqueada->'bloqueos'?'periodo_cerrado' THEN RAISE EXCEPTION 'Periodo cerrado'; END IF;
   RAISE SQLSTATE 'ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 -- Un adjunto sustituido entre la propuesta y su autorización invalida la decisión.
 vista:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object(
   'clave',gen_random_uuid(),'origen','documento','soporte',documento));
 IF vista->>'elegible' IS DISTINCT FROM 'true' OR vista::text LIKE '%aviso.pdf%' THEN RAISE EXCEPTION 'Adjunto no válido %',vista; END IF;
 decision:=jsonb_build_object('id',vista->'id','revision',vista->'revision','autorizacion','CAPTURAR COMPRA NO FISCAL');
 BEGIN
   UPDATE storage.objects SET metadata='{"size":987,"eTag":"distinto"}' WHERE bucket_id='documentos' AND name=ruta;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'capturar_nacional',decision);
   RAISE EXCEPTION 'Aceptó un adjunto cambiado';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   resultado:=public.mcp_operacion_embarque(huella,NULL,'capturar_nacional',decision);
   IF resultado#>>'{acuse,origen}' IS DISTINCT FROM 'documento' OR resultado::text LIKE '%aviso.pdf%'
     OR NOT EXISTS(SELECT FROM public.proveedor_facturas x WHERE x.id=(resultado#>>'{acuse,factura}')::uuid
       AND x.notas LIKE '%Documento del expediente '||documento||'%' AND x.notas NOT LIKE '%Inferencia%'
       AND x.estado_aprobacion='pendiente' AND x.uuid_fiscal IS NULL)
   THEN RAISE EXCEPTION 'No distinguió el documento original'; END IF;
   RAISE SQLSTATE 'ZX001';
 EXCEPTION WHEN SQLSTATE 'ZX001' THEN NULL; END;
 vista:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos);
 IF vista->>'elegible' IS DISTINCT FROM 'true' OR (vista->>'total')::numeric IS DISTINCT FROM 60
   OR vista->>'origen'<>'inferencia' OR vista?'sello' OR vista?'factura'
   OR EXISTS(SELECT FROM public.proveedor_facturas x WHERE x.organization_id=org)
 THEN RAISE EXCEPTION 'La propuesta creó deuda o perdió sus datos %',vista; END IF;
 decision:=jsonb_build_object('id',vista->'id','revision',vista->'revision','autorizacion','CAPTURAR COMPRA NO FISCAL');
 PERFORM pg_temp.buzon_351(huella,datos,datos,decision);
 resultado:=public.mcp_operacion_embarque(huella,NULL,'capturar_nacional',decision);
 compra:=(resultado#>>'{acuse,factura}')::uuid;
 SELECT to_jsonb(f) INTO anterior FROM public.proveedor_facturas f WHERE id=compra;
 IF resultado IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'capturar_nacional',decision)
    OR anterior->>'estado_aprobacion' IS DISTINCT FROM 'pendiente' OR anterior->>'uuid_fiscal' IS NOT NULL
    OR anterior->>'archivo_xml_url' IS NOT NULL OR anterior->>'created_by' IS DISTINCT FROM usuario::text
    OR anterior->>'notas' NOT LIKE '%Inferencia del BL TEST-BL-351%' OR (anterior->>'fecha_emision')::date<>fecha
    OR NOT EXISTS(SELECT FROM public.proveedor_facturas_conceptos x WHERE x.proveedor_factura_id=compra
      AND x.concepto_costo_id=costo AND x.monto=12 AND x.cantidad=5)
 THEN RAISE EXCEPTION 'No conservó el origen, el vínculo o las unidades %',resultado; END IF;
 bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
 IF NOT bloqueada->'bloqueos'?'posible_duplicado' OR NOT bloqueada->'bloqueos'?'costo_incompatible'
 THEN RAISE EXCEPTION 'Nueva solicitud sobre costo ocupado'; END IF;
 aprobacion:=jsonb_build_object('accion','aprobar_inicial','clave',gen_random_uuid(),'embarque',embarque,'factura',compra,
    'motivo','Confirmo la compra nacional revisada y sus cinco unidades.');
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',aprobacion);
   RAISE EXCEPTION 'El permiso de captura también aprobó';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',credencial,true);
 PERFORM public.configurar_operaciones_mcp(acceso,ARRAY['aprobar_inicial'],(permisos->>'revision')::uuid);
 PERFORM set_config('request.jwt.claims',servicio,true);
 vista:=public.mcp_operacion_embarque(huella,NULL,'preparar',aprobacion);
 IF vista->>'elegible' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'No pudo revisar la captura %',vista; END IF;
 decision:=jsonb_build_object('id',vista->'id','revision',vista->'revision','autorizacion','APROBAR COMPRA INICIAL');
 PERFORM pg_temp.buzon_351(huella,datos,aprobacion,decision);
 BEGIN
   UPDATE public.organization_members m SET role='tesorero' WHERE m.organization_id=caso.org AND m.user_id=usuario;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'aprobar_inicial',decision);
   RAISE EXCEPTION 'Aprobación después de un cambio de rol';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.lp_connections x SET remote_suspended=true WHERE x.org=caso.org;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'aprobar_inicial',decision);
   RAISE EXCEPTION 'Aprobó con suspensión remota sobrevenida';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE public.proveedor_facturas SET notas='Edición posterior' WHERE id=compra;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'aprobar_inicial',decision);
   RAISE EXCEPTION 'Aprobó tras edición';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 comprobante:=public.mcp_operacion_embarque(huella,NULL,'aprobar_inicial',decision);
 IF comprobante IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'estado',jsonb_build_object('id',vista->'id'))
   OR comprobante#>>'{acuse,aprobacion}' IS DISTINCT FROM 'aprobada' OR (comprobante#>>'{acuse,saldo}')::numeric<>60
   OR NOT EXISTS(SELECT FROM public.proveedor_facturas f WHERE f.id=compra AND f.aprobada_por=usuario AND f.total=60)
   OR (SELECT count(*) FROM public.conceptos_costo x WHERE x.embarque_id=embarque)<>1
   OR EXISTS(SELECT FROM public.pagos_proveedor x WHERE x.proveedor_factura_id=compra)
   OR EXISTS(SELECT FROM public.bbva_movimientos x WHERE x.organization_id=org)
 THEN RAISE EXCEPTION 'Acuse o saldo incongruente %',comprobante; END IF;
 -- Simular un pago ordinario posterior, fuera de la operación MCP.
 PERFORM set_config('request.jwt.claims',credencial,true);
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(banco,org,'Prueba','BBVA','USD',1000,fecha-10);
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(fecha,18,fecha-1) ON CONFLICT DO NOTHING;
 PERFORM public.registrar_pago_proveedor_atomico(compra,fecha,12,'USD','Transferencia','TEST',banco,'',18);
 PERFORM set_config('request.jwt.claims',servicio,true);
 bloqueada:=public.mcp_operacion_embarque(huella,NULL,'preparar',aprobacion||jsonb_build_object('clave',gen_random_uuid()));
 IF bloqueada->>'elegible' IS DISTINCT FROM 'false' OR NOT bloqueada->'bloqueos'?'captura_modificada'
    OR bloqueada->>'aprobacion' IS DISTINCT FROM 'aprobada' OR (bloqueada->>'saldo')::numeric IS DISTINCT FROM 48
 THEN RAISE EXCEPTION 'La vista bloqueada debe mostrar la aprobación y el saldo actuales %',bloqueada; END IF;
END $probar$;
ROLLBACK;
