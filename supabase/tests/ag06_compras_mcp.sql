-- Compras · La simulación completa se revierte junto con la cola del puente.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 proveedor uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid(); factura uuid:=gen_random_uuid();
 origen uuid:=gen_random_uuid(); destino uuid:=gen_random_uuid(); previo uuid:=gen_random_uuid();
 nuevo uuid:=gen_random_uuid(); ajuste uuid; intento uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid();
 sesion text:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 cuenta uuid:=gen_random_uuid(); llave text:=encode(sha256(convert_to(actor::text,'UTF8')),'hex');
 propuesta jsonb; datos jsonb; idp uuid; entrada uuid:=gen_random_uuid(); nueva uuid:=gen_random_uuid();
 foto jsonb; acuse jsonb; justificacion text:='Flete acreditado para el contenedor de destino por la nota de proveedor';
BEGIN
 IF has_function_privilege('authenticated','public._ag06_reasignacion(uuid,uuid,uuid,uuid)','EXECUTE')
  OR has_function_privilege('anon','public.ag06_reasignar(uuid,uuid,uuid,text,text,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'Permisos de reasignación incorrectos'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Fletes QA');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'admin_org');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'admin_org') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'Fletes QA','qa@example.test');
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,subtipo_gasto,origen_proveedor)
   VALUES(proveedor,empresa,'Fletes QA','GastoOperativo','Otros','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre,tipo_contable)
   VALUES(categoria,empresa,'Fletes QA','CostoDirectoEmbarque');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(empresa,'AAA010101AAA',public.fecha_negocio_mx()-90,'paused',true,false,false,'prueba','clave-sintetica');
 PERFORM set_config('request.jwt.claims',sesion,true);
 INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,modo,tipo,estado,bl_master,bl_house,contenedor)
   VALUES(origen,empresa,'ELIMP90210',cliente,'Marítimo','Importación','Por liquidar','QA-M1','QA-H1','QA-C1'),
         (destino,empresa,'ELIMP90263',cliente,'Marítimo','Importación','Por liquidar','QA-M2','QA-H2','QA-C2');
 INSERT INTO public.conceptos_costo(id,organization_id,embarque_id,proveedor_id,concepto,monto,moneda)
   VALUES(previo,empresa,origen,proveedor,'Flete',4303,'USD'),(nuevo,empresa,destino,proveedor,'Flete',4303,'USD');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,folio_proveedor,
     categoria_presupuesto_id,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,
     fecha_emision,embarque_id,archivo_pdf_url)
   VALUES(factura,empresa,proveedor,'Fletes QA','QA-DEBIT-095',categoria,'USD',17,4303,0,4303,
     'Vigente','pendiente',public.fecha_negocio_mx()-30,origen,'qa.pdf');
 INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto)
   VALUES(empresa,factura,previo,4303),(empresa,factura,NULL,4150),(empresa,factura,NULL,153);
 INSERT INTO public.embarque_facturas_entrantes(id,organization_id,embarque_id,proveedor_id,proveedor_factura_id,
   archivo_path,archivo_hash,nombre_archivo,estado)
   VALUES(doc,empresa,origen,proveedor,factura,'qa.pdf',doc::text,'QA.pdf','capturada'),
    (gen_random_uuid(),empresa,destino,proveedor,NULL,'qa2.pdf',intento::text,'QA2.pdf','por_capturar');
 INSERT INTO public.embarque_facturas_entrantes_conceptos(entrante_id,concepto_costo_id,organization_id)
   VALUES(doc,previo,empresa);
 PERFORM public.aprobar_factura_proveedor(factura,true,NULL,(SELECT updated_at FROM public.proveedor_facturas WHERE id=factura));
 ajuste:=public.cerrar_factura_proveedor_sin_pago(factura,'ajuste_historico','Histórico sin movimiento de banco');

 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Cuenta prueba','BBVA','USD',70000,'2026-08-01');
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 VALUES(empresa,actor,public._mcp_perfil(empresa,actor),llave,true,now()+interval '1 hour');
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 INSERT INTO public.proveedor_facturas(organization_id,proveedor_id,proveedor_nombre,folio_proveedor,
     categoria_presupuesto_id,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,embarque_id)
   VALUES(empresa,proveedor,'Fletes QA','DEBIT-QA-ANULADA',categoria,'USD',17,6403,0,6403,'Cancelada','pendiente',public.fecha_negocio_mx()-25,destino);
 SET LOCAL ROLE service_role;
 foto:=public.mcp_servicio(llave,'consultar',jsonb_build_object('cuenta',cuenta,'folio','DEBIT-QA-ANULADA'));
 IF foto#>>'{documentos,0,estado}' IS DISTINCT FROM 'Cancelada' OR (foto#>>'{documentos,0,saldo}')::numeric IS DISTINCT FROM 0
    OR foto#>>'{documentos,0,aprobacion}' IS DISTINCT FROM 'pendiente' THEN RAISE EXCEPTION 'Cancelada exigible %',foto; END IF;
 foto:=public.mcp_servicio(llave,'consultar',jsonb_build_object('vista','embarque','expediente','ELIMP90210'));
 IF foto#>>'{facturas,0,liquidacion}' IS DISTINCT FROM 'ajuste' THEN RAISE EXCEPTION 'Falta el ajuste %',foto; END IF;
 foto:=public.mcp_servicio(llave,'consultar',jsonb_build_object('vista','expediente_proveedor','factura',factura));
 IF foto#>>'{pagos,0,ajuste}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Pago interpretado como banco'; END IF;
 foto:=public.mcp_servicio(llave,'consultar',jsonb_build_object('vista','duplicados_proveedor','proveedor',proveedor,'folio','qa-debit-095','fecha',public.fecha_negocio_mx()-30));
 IF foto#>>'{documentos,0,mismaFecha}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'No detectó duplicado'; END IF;
 datos:=jsonb_build_object('accion','reasignar','cuenta',cuenta,'clave',intento,'motivo',justificacion,'factura',factura,'destino',destino,'costo',nuevo);
 propuesta:=public.mcp_servicio(llave,'preparar',datos);
 idp:=(propuesta->>'id')::uuid;
 IF propuesta IS DISTINCT FROM public.mcp_servicio(llave,'preparar',datos) THEN RAISE EXCEPTION 'Duplicó propuesta'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 foto:=public.ag06_propuesta(idp,'detalle');
 IF foto->>'estado' IS DISTINCT FROM 'pendiente' THEN RAISE EXCEPTION 'No se puede revisar %',foto; END IF;
 BEGIN
  PERFORM public.ag06_propuesta(idp,'aprobar',foto->>'version',gen_random_uuid());
  RAISE EXCEPTION 'Acuse ajeno';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_DATOS' THEN RAISE; END IF; END;
 acuse:=public.ag06_propuesta(idp,'aprobar',foto->>'version');
 IF acuse IS DISTINCT FROM public.ag06_propuesta(idp,'aprobar',foto->>'version') THEN RAISE EXCEPTION 'Segundo acuse'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 foto:=public.mcp_servicio(llave,'estado',jsonb_build_object('id',idp));
 IF foto->>'estado' IS DISTINCT FROM 'registrada' THEN RAISE EXCEPTION 'Sin acuse'; END IF;
 SET LOCAL ROLE postgres;
 PERFORM set_config('request.jwt.claims',sesion,true);
 IF NOT EXISTS(SELECT FROM public.proveedor_facturas p JOIN public.pagos_proveedor a ON a.proveedor_factura_id=p.id
     WHERE p.id=factura AND p.embarque_id=destino AND a.es_ajuste AND a.deleted_at IS NULL AND a.cuenta_bancaria_id IS NULL)
   THEN RAISE EXCEPTION 'No se conservó ajuste'; END IF;
 INSERT INTO public.embarque_facturas_entrantes(id,organization_id,embarque_id,proveedor_id,archivo_path,archivo_hash,nombre_archivo,estado)
 VALUES(entrada,empresa,origen,proveedor,'pendiente.pdf',entrada::text,'Pendiente.pdf','por_capturar');
 datos:=jsonb_build_object('accion','factura_proveedor','cuenta',cuenta,'clave',gen_random_uuid(),'motivo',justificacion,'embarque',origen,
  'entrante',entrada,'proveedor',proveedor,'costo',previo,'folio','QA-NUEVO','importe',4303,'moneda','USD','fecha',public.fecha_negocio_mx()-25,'tipoCambio',17);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 propuesta:=public.mcp_servicio(llave,'preparar',datos);
 idp:=(propuesta->>'id')::uuid;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
  PERFORM public.ag06_propuesta(idp,'aprobar',propuesta->>'version',nueva);
  RAISE EXCEPTION 'Aprobó captura sin factura';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,folio_proveedor,
     categoria_presupuesto_id,moneda,tipo_cambio_usd,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,embarque_id,archivo_pdf_url)
   VALUES(nueva,empresa,proveedor,'Fletes QA','QA-NUEVO',categoria,'USD',17,4303,0,4303,'Vigente','pendiente',public.fecha_negocio_mx()-25,origen,'pendiente.pdf');
 INSERT INTO public.proveedor_facturas_conceptos(organization_id,proveedor_factura_id,concepto_costo_id,monto) VALUES(empresa,nueva,previo,4303);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 PERFORM public.capturar_factura_entrante(entrada,nueva);
 acuse:=public.ag06_propuesta(idp,'aprobar',propuesta->>'version',nueva);
 IF acuse->>'factura' IS DISTINCT FROM nueva::text THEN RAISE EXCEPTION 'No se concilió captura'; END IF;
 RAISE NOTICE 'Compras · ajuste conservado, propuesta recuperable y buzón cotejado';
END $prueba$;
ROLLBACK;
