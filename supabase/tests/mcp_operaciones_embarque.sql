-- Exclusivo para PostgreSQL local desechable. Datos sintéticos. Todo se revierte.
BEGIN;
SET LOCAL statement_timeout='45s';
-- El esquema público contiene la entrada web. Comprobar el motor compartido ya instalado.
DO $validacion$
DECLARE cuerpo text;
BEGIN
 SELECT prosrc INTO STRICT cuerpo FROM pg_proc
 WHERE oid='mcp_privado.aprobar_compra(uuid,boolean,text,timestamptz,uuid,uuid)'::regprocedure;
 IF cuerpo !~ 'IF p_aprobar THEN\s+PERFORM public\._cxp_validar_aprobacion\(p_id,\s*p_motivo\)'
    OR regexp_count(cuerpo,'_cxp_validar_aprobacion\(')<>1
 THEN RAISE EXCEPTION 'La validación CxP debe ejecutarse una vez y sólo al aprobar'; END IF;
END $validacion$;
DO $probar$
<<caso>>
DECLARE
 org uuid:=gen_random_uuid(); usuario uuid:=gen_random_uuid(); cli uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid(); embarque uuid:=gen_random_uuid(); costo uuid:=gen_random_uuid();
 compra uuid:=gen_random_uuid(); venta uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid();
 comision uuid:=gen_random_uuid(); broker uuid:=gen_random_uuid();
 banco uuid:=gen_random_uuid(); acceso uuid:=gen_random_uuid(); otro uuid:=gen_random_uuid();
 fecha date:=public.fecha_negocio_mx()-2; huella text:=encode(sha256(convert_to(acceso::text,'UTF8')),'hex');
 credencial jsonb:=jsonb_build_object('role','authenticated','sub',usuario);
 habilitar text[]:=ARRAY['reaprobar','cerrar','vincular']; permisos jsonb; pago jsonb;
 intento jsonb; propuesta jsonb; decision jsonb; resultado jsonb; anterior jsonb; consulta jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre,rfc) VALUES(org,'Empresa prueba MCP','AAA010101AAA');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 VALUES(usuario,usuario||'@puente.example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,usuario,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(usuario,'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(org,'AAA010101AAA',fecha-14,'paused',true,org::text,'local-sintetico',false,false);
 PERFORM set_config('request.jwt.claims',credencial::text,true);
 INSERT INTO public.clientes(id,organization_id,nombre,email,sin_comision)
 VALUES(cli,org,'Cliente prueba','cliente@puente.example.test',true);
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo)
 VALUES(proveedor,org,'Proveedor prueba','Logistico','Naviera');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Pruebas');
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,tipo_servicio,estado,tipo_cambio_usd)
 VALUES(embarque,org,cli,'DEMO-2026-9531','Marítimo','Importación','LCL','EIR',18);
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(banco,org,'Prueba','BBVA','USD',1000,fecha-10);
 INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,moneda,monto)
 VALUES(costo,org,embarque,proveedor,'Flete','USD',175);
 INSERT INTO public.proveedor_facturas(id,organization_id,embarque_id,proveedor_id,proveedor_nombre,folio_proveedor,
   categoria_presupuesto_id,fecha_emision,moneda,tipo_cambio_usd,subtotal,total,estado,archivo_pdf_url)
 VALUES(compra,org,embarque,proveedor,'Proveedor prueba','TEST-ST',categoria,fecha,'USD',18,175,175,'Vigente','prueba.pdf');
 INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,descripcion,cantidad,monto)
 SELECT org,compra,'Partida '||i,1,35 FROM generate_series(1,5) i;
 PERFORM public.aprobar_factura_proveedor(compra,true,NULL,
    (SELECT updated_at FROM public.proveedor_facturas WHERE id=compra));
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(fecha,18,fecha-1) ON CONFLICT DO NOTHING;
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,
   fecha_vencimiento,moneda,tipo_cambio,subtotal,total,estado,metodo_pago,ambiente)
 VALUES(venta,org,cli,'Prueba','PRUEBA-999',embarque,fecha,fecha+5,'USD',18,375,375,'Borrador','PUE','sandbox');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
 VALUES(venta,org,embarque,'Servicio de prueba',1,375,375,'USD');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=venta;
 INSERT INTO public.pagos_factura(organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
   monto_aplicado_factura,cuenta_bancaria_id)
 VALUES(org,venta,fecha,435,'USD',18,435,banco);
 pago:=public.registrar_pago_proveedor_atomico(compra,fecha,175,'USD','Transferencia','TEST',banco,'',18);
 INSERT INTO public.mcp_accesos(id,org,persona,perfil,preparar,huella,vence)
 VALUES(acceso,org,usuario,public._mcp_perfil(org,usuario),true,huella,clock_timestamp()+interval '1 hour');
 permisos:=public.configurar_operaciones_mcp(acceso);
 IF permisos->'permisos' IS DISTINCT FROM '[]'::jsonb THEN RAISE EXCEPTION 'PERMISOS_HEREDADOS'; END IF;
 permisos:=public.configurar_operaciones_mcp(acceso,habilitar);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 intento:=jsonb_build_object('accion','vincular','clave',gen_random_uuid(),'embarque',embarque,'factura',compra,
     'costo',costo,'motivo','Revisé el documento de prueba y su pago.');
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento);

 -- Sin permiso de ejecución no se preparan decisiones. La consulta de estado corresponde
 -- al acceso que generó la propuesta, aunque exista una segunda credencial del mismo actor.
 IF has_function_privilege('authenticated','public.mcp_operacion_embarque(text,uuid,text,jsonb)','execute')
    OR has_function_privilege('anon','public.configurar_operaciones_mcp(uuid,text[],uuid)','execute')
    OR has_function_privilege('service_role','mcp_privado.cerrar(uuid,boolean,uuid,uuid)','execute')
 THEN RAISE EXCEPTION 'PERMISO_INDEBIDO'; END IF;
 otro:=public.mcp_oauth_alta(org,usuario,'https://oauth.example.test','sujeto-1','cliente-1',true,
    clock_timestamp()+interval '1 hour');
 IF public.mcp_operacion_embarque(NULL,otro,'contexto','{}')->'permisos'<>'[]'
 THEN RAISE EXCEPTION 'OAUTH_HEREDO_PERMISOS'; END IF;
 BEGIN
   PERFORM public.mcp_operacion_embarque(NULL,otro,'preparar',intento);
   RAISE EXCEPTION 'PREPARACION_NO_AUTORIZADA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
   PERFORM public.mcp_operacion_embarque(NULL,otro,'estado',jsonb_build_object('id',propuesta->'id'));
   RAISE EXCEPTION 'SOLICITUD_AJENA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 decision:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion','VINCULAR COSTO');
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision||'{"autorizacion":"CERRAR EMBARQUE"}');
   RAISE EXCEPTION 'ACEPTO_CONFIRMACION_DISTINTA';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',intento||jsonb_build_object('costo',gen_random_uuid()));
   RAISE EXCEPTION 'ACEPTO_REUSO_CLAVE';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   UPDATE public.organization_members m SET role='tesorero' WHERE m.organization_id=caso.org AND m.user_id=usuario;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
   RAISE EXCEPTION 'CAMBIO_MEMBRESIA_IGNORADO';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
   UPDATE public.mcp_accesos SET revocado=clock_timestamp() WHERE id=acceso;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
   RAISE EXCEPTION 'CONEXION_REVOCADA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'preparar',
      intento||jsonb_build_object('embarque',gen_random_uuid(),'clave',gen_random_uuid()));
   RAISE EXCEPTION 'EXPEDIENTE_AJENO';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claims',credencial::text,true);
 permisos:=public.configurar_operaciones_mcp(acceso,ARRAY['cerrar'],(permisos->>'revision')::uuid);
 PERFORM public.configurar_operaciones_mcp(otro,ARRAY['cerrar']);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
   RAISE EXCEPTION 'REVOCACION_IGNORADA';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 PERFORM set_config('request.jwt.claims',credencial::text,true);
 permisos:=public.configurar_operaciones_mcp(acceso,habilitar,(permisos->>'revision')::uuid);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 IF public.mcp_operacion_embarque(huella,NULL,'estado',jsonb_build_object('id',propuesta->'id'))->>'estado'
    IS DISTINCT FROM 'desactualizada' THEN RAISE EXCEPTION 'REVIVIO_SOLICITUD'; END IF;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
   RAISE EXCEPTION 'REUSO_DESPUES_DE_REVOCAR';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 intento:=intento||jsonb_build_object('clave',gen_random_uuid());
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento);
 -- Un fallo tras la decisión deshace tanto el vínculo como la bitácora y su acuse.
 decision:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion','VINCULAR COSTO');
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
   RAISE EXCEPTION 'ERROR_SINTETICO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'ERROR_SINTETICO' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT FROM public.proveedor_facturas_conceptos WHERE concepto_costo_id=costo)
   OR EXISTS(SELECT FROM public.bitacora_actividad b WHERE b.organization_id=caso.org
     AND b.accion='vincular_factura_conceptos_costo')
   OR (public.mcp_operacion_embarque(huella,NULL,'estado',jsonb_build_object('id',propuesta->'id'))->>'estado')
     IS DISTINCT FROM 'pendiente'
 THEN RAISE EXCEPTION 'FALLO_NO_ATOMICO'; END IF;

 -- Antes de guardar la versión explícita, el respaldo válido debía haberse registrado
 -- en la misma transacción que la asignación y la pérdida de aprobación.
 BEGIN
   WITH previa AS MATERIALIZED (SELECT * FROM public.proveedor_facturas WHERE id=compra),
   vinculo AS (
     INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,
       descripcion,cantidad,monto)
     SELECT caso.org,compra,costo,'Flete',1,f.subtotal FROM previa f RETURNING id
   )
   INSERT INTO public.bitacora_actividad(organization_id,usuario_id,accion,modulo,entidad_id,entidad_nombre,detalles)
   SELECT caso.org,usuario,'vincular_factura_conceptos_costo','cxp',compra,f.folio_interno,
     jsonb_build_object('vinculo_id',v.id,'concepto_costo_id',costo,'pago_existente',pago->'pago_id',
        'aprobada_at_anterior',f.aprobada_at) FROM previa f CROSS JOIN vinculo v;
   consulta:=public.mcp_operacion_embarque(huella,NULL,'preparar',
     (intento-'costo')||jsonb_build_object('accion','reaprobar','clave',gen_random_uuid()));
   IF consulta->>'elegible' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'HISTORICO_INVALIDO'; END IF;
   BEGIN
     UPDATE public.proveedor_facturas SET folio_proveedor='TEST-HISTORICO' WHERE id=compra;
     consulta:=public.mcp_operacion_embarque(huella,NULL,'preparar',
       (intento-'costo')||jsonb_build_object('accion','reaprobar','clave',gen_random_uuid()));
     IF NOT consulta->'bloqueos'?'correccion_sin_verificar' THEN RAISE EXCEPTION 'HISTORICO_MODIFICADO'; END IF;
     RAISE EXCEPTION 'REVERTIR_CAMBIO';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'REVERTIR_CAMBIO' THEN RAISE; END IF;
   END;
   RAISE EXCEPTION 'REVERTIR_HISTORICO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'REVERTIR_HISTORICO' THEN RAISE; END IF;
 END;

 IF propuesta->>'estado'<>'pendiente' OR propuesta->>'elegible'<>'true'
    OR propuesta->>'pago' IS DISTINCT FROM pago->>'pago_id' OR propuesta->>'movimiento' IS DISTINCT FROM pago->>'movimiento_id'
    OR propuesta IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'preparar',intento)
 THEN RAISE EXCEPTION 'VISTA_VINCULO_INVALIDA'; END IF;
 decision:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion','VINCULAR COSTO');
 resultado:=public.mcp_operacion_embarque(huella,NULL,'vincular',decision);
 IF resultado#>>'{acuse,aprobacion}' IS DISTINCT FROM 'pendiente'
    OR resultado IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'vincular',decision)
    OR resultado IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'estado',jsonb_build_object('id',propuesta->'id'))
    OR NOT EXISTS(SELECT FROM public.bitacora_actividad b
      JOIN public.proveedor_facturas f ON f.id=b.entidad_id AND f.organization_id=b.organization_id
      WHERE f.id=compra AND b.accion='vincular_factura_conceptos_costo'
        AND b.detalles->'version_factura_utc'=to_jsonb(f.updated_at AT TIME ZONE 'UTC'))
 THEN RAISE EXCEPTION 'ACUSE_VINCULO_INVALIDO'; END IF;
 consulta:=public.mcp_operacion_embarque(NULL,otro,'preparar',jsonb_build_object(
    'embarque',embarque,'accion','cerrar','clave',gen_random_uuid(),'motivo','Prueba cierre con compra pendiente.'));
 IF NOT consulta->'bloqueos'?'reaprobacion_pendiente' THEN RAISE EXCEPTION 'PENDIENTE_OMITIDO'; END IF;
 BEGIN
   PERFORM public.mcp_operacion_embarque(huella,NULL,'listado','{"familia":"operativa"}');
   RAISE EXCEPTION 'LISTADO_SIN_PERMISO';
 EXCEPTION WHEN insufficient_privilege THEN NULL;
 END;
 INSERT INTO mcp_privado.permisos(acceso,nombres,autorizado_por) VALUES(acceso,ARRAY['lc_mis_solicitudes'],usuario);
 consulta:=public.mcp_operacion_embarque(huella,NULL,'listado',jsonb_build_object(
    'familia','operativa','estado','registrada','factura',compra,'embarque',embarque));
 IF consulta->>'total'<>'1' OR consulta#>>'{filas,0,id}' IS DISTINCT FROM propuesta->>'id'
   OR (consulta#>'{filas,0}')?'cuenta' THEN RAISE EXCEPTION 'LISTADO_INVALIDO'; END IF;
 anterior:=intento;
 intento:=(intento-'costo')||jsonb_build_object('accion','reaprobar','clave',gen_random_uuid());
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento);
 decision:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion','REAPROBAR FACTURA');
 resultado:=public.mcp_operacion_embarque(huella,NULL,'reaprobar',decision);
 IF resultado#>>'{acuse,aprobacion}' IS DISTINCT FROM 'aprobada' OR resultado#>>'{acuse,saldo}' IS NULL
    OR (resultado#>>'{acuse,saldo}')::numeric<>0
    OR (SELECT aprobada_por FROM public.proveedor_facturas WHERE id=compra) IS DISTINCT FROM usuario
    OR resultado IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'reaprobar',decision)
 THEN RAISE EXCEPTION 'ACUSE_APROBACION_INVALIDO'; END IF;
 IF (SELECT count(*) FROM public.pagos_proveedor WHERE proveedor_factura_id=compra)<>1
    OR (SELECT count(*) FROM public.bbva_movimientos WHERE pago_proveedor_id=(pago->>'pago_id')::uuid)<>1
    OR (SELECT count(*) FROM public.proveedor_facturas_conceptos WHERE proveedor_factura_id=compra AND concepto_costo_id IS NULL)<>5
 THEN RAISE EXCEPTION 'COMPRA_DUPLICADA'; END IF;
 -- Si la aprobación cae por otra causa, el respaldo del vínculo ya no corresponde.
 BEGIN
   UPDATE public.proveedor_facturas SET folio_proveedor='TEST-EDITADO' WHERE id=compra;
   consulta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento||jsonb_build_object('clave',gen_random_uuid()));
   IF consulta->>'aprobacion' IS DISTINCT FROM 'pendiente' OR consulta->>'elegible' IS DISTINCT FROM 'false'
      OR NOT consulta->'bloqueos'?'correccion_sin_verificar'
   THEN RAISE EXCEPTION 'REAPROBACION_POR_OTRA_EDICION'; END IF;
   RAISE EXCEPTION 'REVERTIR_EDICION';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'REVERTIR_EDICION' THEN RAISE; END IF;
 END;
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',anterior||jsonb_build_object('clave',gen_random_uuid()));
 IF NOT propuesta->'bloqueos'?'ya_vinculado' OR propuesta->>'aprobacion'<>'aprobada'
 THEN RAISE EXCEPTION 'VINCULO_REPETIDO'; END IF;
 -- Una comisión previa sin nota se vuelve definitiva al cerrar. Un broker nuevo
 -- cambiaría al beneficiario en ese momento, incluso sin recálculo manual.
 INSERT INTO public.comisiones_devengadas(id,organization_id,pago_factura_id,embarque_id,factura_id,
   monto_cobrado_mxn,utilidad_prorrateada_mxn,porcentaje_aplicado,comision_mxn,estado)
 SELECT comision,caso.org,p.id,embarque,venta,7830,3600,10,360,'Devengada'
 FROM public.pagos_factura p WHERE p.factura_id=venta AND p.deleted_at IS NULL;
 INSERT INTO public.crm_brokers(id,organization_id,nombre,email,comision_pct,activo)
 VALUES(broker,org,'Broker de prueba','broker@puente.example.test',10,true);
 intento:=(intento-'factura')||jsonb_build_object('accion','cerrar','clave',gen_random_uuid());
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento);

 IF propuesta->>'estado' IS DISTINCT FROM 'pendiente' THEN RAISE EXCEPTION 'CIERRE_NO_PREPARADO'; END IF;
 decision:=jsonb_build_object('id',propuesta->'id','revision',propuesta->'revision','autorizacion','CERRAR EMBARQUE');
 BEGIN
   UPDATE public.crm_empresas x SET broker_id=broker WHERE x.organization_id=caso.org AND x.cliente_id=cli;
   IF NOT FOUND THEN RAISE EXCEPTION 'EMPRESA_FALTANTE'; END IF;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'cerrar',decision);
   RAISE EXCEPTION 'CAMBIO_BROKER_IGNORADO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT FROM public.embarques WHERE id=embarque AND estado='Cerrado')
    OR NOT EXISTS(SELECT FROM public.comisiones_devengadas WHERE id=comision AND comision_mxn=360 AND NOT definitiva)
    OR EXISTS(SELECT FROM public.comisiones_broker WHERE comision_devengada_id=comision)
 THEN RAISE EXCEPTION 'CIERRE_PARCIAL_TRAS_CAMBIO_BROKER'; END IF;
 -- También sellar al broker ya asignado y su comisión, aun sin embarque_id en el espejo.
 BEGIN
   UPDATE public.crm_empresas x SET broker_id=broker WHERE x.organization_id=caso.org AND x.cliente_id=cli;
   INSERT INTO public.comisiones_broker(organization_id,comision_devengada_id,pago_factura_id,factura_id,broker_id,comision_mxn)
   SELECT caso.org,comision,c.pago_factura_id,venta,broker,260 FROM public.comisiones_devengadas c WHERE c.id=comision;
   consulta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento||jsonb_build_object('clave',gen_random_uuid()));
   IF consulta->>'estado' IS DISTINCT FROM 'pendiente' OR consulta?'sello' OR strpos(consulta::text,broker::text)>0
   THEN RAISE EXCEPTION 'VISTA_BROKER_INVALIDA'; END IF;
   FOR cambio IN 1..2 LOOP
     BEGIN
       IF cambio=1 THEN UPDATE public.crm_brokers SET activo=false WHERE id=broker;
       ELSE UPDATE public.comisiones_broker SET comision_mxn=270 WHERE comision_devengada_id=comision; END IF;
       PERFORM public.mcp_operacion_embarque(huella,NULL,'cerrar',
         decision||jsonb_build_object('id',consulta->'id','revision',consulta->'revision'));
       RAISE EXCEPTION 'CAMBIO_COMISION_EXTERNA_IGNORADO';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
     END;
   END LOOP;
   RAISE EXCEPTION 'REVERTIR_BROKER';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'REVERTIR_BROKER' THEN RAISE; END IF;
 END;
 -- Un cambio documental entre revisión y decisión invalida la autorización previa.
 BEGIN
   INSERT INTO public.documentos_embarque(organization_id,embarque_id,nombre,estado)
   VALUES(org,embarque,'Prueba','No aplica');
   PERFORM public.mcp_operacion_embarque(huella,NULL,'cerrar',decision);
   RAISE EXCEPTION 'CIERRE_DESACTUALIZADO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 BEGIN
   UPDATE mcp_privado.operaciones_embarque SET vence=statement_timestamp()-interval '1 second'
   WHERE id=(propuesta->>'id')::uuid;
   PERFORM public.mcp_operacion_embarque(huella,NULL,'cerrar',decision);
   RAISE EXCEPTION 'CIERRE_CADUCADO';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF;
 END;
 resultado:=public.mcp_operacion_embarque(huella,NULL,'cerrar',decision);
 IF resultado#>>'{acuse,estadoEmbarque}' IS DISTINCT FROM 'Cerrado'
    OR resultado IS DISTINCT FROM public.mcp_operacion_embarque(huella,NULL,'cerrar',decision)
    OR (SELECT count(*) FROM public.cierre_embarque_log WHERE embarque_id=embarque AND usuario_id=usuario AND accion='cerrar')<>1
    OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=embarque AND e.estado='Cerrado' AND e.cerrado_por=usuario
      AND e.cerrado_snapshot->>'forzado_admin'='false' AND e.cerrado_snapshot->>'automatico'='false')
    OR NOT EXISTS(SELECT FROM public.comisiones_devengadas c WHERE c.id=comision AND c.definitiva AND c.comision_mxn=360)
    OR EXISTS(SELECT FROM public.comisiones_broker WHERE comision_devengada_id=comision)
    OR (SELECT state FROM public.lp_connections WHERE lp_connections.org=caso.org) IS DISTINCT FROM 'paused'
 THEN RAISE EXCEPTION 'ACUSE_CIERRE_INVALIDO'; END IF;
 propuesta:=public.mcp_operacion_embarque(huella,NULL,'preparar',intento||jsonb_build_object('clave',gen_random_uuid()));
 IF NOT propuesta->'bloqueos'?'ya_cerrado' THEN RAISE EXCEPTION 'CIERRE_REPETIDO'; END IF;
END $probar$;
ROLLBACK;
