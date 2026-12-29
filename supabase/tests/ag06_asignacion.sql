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
 SET LOCAL ROLE authenticated;
 foto:=public.ag06_reasignar(factura,destino);
 IF foto IS DISTINCT FROM public.ag06_reasignar(factura,destino,nuevo) OR foto->>'porRevisar'<>'1'
   THEN RAISE EXCEPTION 'La previsualización no corresponde al costo único'; END IF;
 BEGIN
   PERFORM public.ag06_reasignar(factura,destino,nuevo,'version-vencida',justificacion,intento);
   RAISE EXCEPTION 'Permitió versión incorrecta';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG06_REASIGNAR_VERSION' THEN RAISE; END IF; END;
 acuse:=public.ag06_reasignar(factura,destino,nuevo,foto->>'version',justificacion,intento);
 IF acuse->>'estado' IS DISTINCT FROM 'registrado'
   OR acuse IS DISTINCT FROM public.ag06_reasignar(factura,destino,nuevo,foto->>'version',justificacion,intento)
   THEN RAISE EXCEPTION 'Repetición de reasignación no idempotente'; END IF;
 SET LOCAL ROLE postgres;
 IF NOT EXISTS(SELECT FROM public.proveedor_facturas WHERE id=factura AND embarque_id=destino AND estado='Pagada'
       AND estado_aprobacion='aprobada' AND archivo_pdf_url='qa.pdf')
   OR NOT EXISTS(SELECT FROM public.pagos_proveedor WHERE id=ajuste AND es_ajuste AND monto=4303 AND cuenta_bancaria_id IS NULL)
   OR EXISTS(SELECT FROM public.bbva_movimientos m WHERE m.organization_id=empresa)
   OR NOT EXISTS(SELECT FROM public.conceptos_costo WHERE id=previo AND estado_liquidacion='Pendiente')
   OR NOT EXISTS(SELECT FROM public.conceptos_costo WHERE id=nuevo AND estado_liquidacion='Pagado')
   OR NOT EXISTS(SELECT FROM public.embarque_facturas_entrantes WHERE id=doc AND embarque_id=destino AND estado='capturada')
   OR NOT EXISTS(SELECT FROM public.embarque_facturas_entrantes_conceptos WHERE entrante_id=doc AND concepto_costo_id=nuevo)
   OR NOT EXISTS(SELECT FROM public.embarque_facturas_entrantes WHERE organization_id=empresa AND estado='por_capturar')
   OR (SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=factura AND accion='reasignar_factura_proveedor')<>1
   THEN RAISE EXCEPTION 'Se perdió el ajuste, el costo, el documento o el historial'; END IF;
END $prueba$;
ROLLBACK;
