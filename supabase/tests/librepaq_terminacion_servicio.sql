-- C13. Servicio de octubre, factura de noviembre y abono de diciembre.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); operador uuid:=gen_random_uuid(); contador uuid:=gen_random_uuid();
 emp2 uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid(); embarque uuid:=gen_random_uuid(); otro uuid:=gen_random_uuid();
 doc uuid:=gen_random_uuid(); factura uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid();
 ruta text:='embarques/'||embarque||'/'||doc||'/123456789abc-POD.pdf'; datos jsonb; resultado jsonb;
 linea uuid:=gen_random_uuid(); vinculo uuid:=gen_random_uuid(); costo uuid:=gen_random_uuid(); cta uuid:=gen_random_uuid(); recibo uuid;
 octubre date:=make_date(least(2026,extract(year FROM public.fecha_negocio_mx()-interval '11 months 7 days')::int),10,1);
 nov date:=(octubre+interval '1 month')::date; dic date:=(octubre+interval '2 months')::date;
BEGIN
 IF has_table_privilege('authenticated','public.embarque_terminaciones','SELECT') OR
   has_function_privilege('anon','public.embarque_terminacion(uuid,uuid,jsonb)','EXECUTE') OR
   has_function_privilege('authenticated','public._embarque_soporte(uuid,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Acceso directo'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba de corte'),(emp2,'Otra empresa');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 SELECT u,u||'@example.test','{"skip_auto_org":true}'::jsonb FROM unnest(ARRAY[actor,operador,contador]) AS u;
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'admin_org'),(org,operador,'coordinador_logistico'),(org,contador,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'admin_org'),(operador,'coordinador_logistico'),(contador,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,org,'Prueba','cliente-c13@example.test');
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado)
 VALUES(embarque,org,cliente,'DEMO-2026-130001','Marítimo','Importación','Entregado'),
   (otro,org,cliente,'DEMO-2026-130002','Marítimo','Importación','Confirmado');
 INSERT INTO storage.objects(bucket_id,name,metadata,owner) VALUES('documentos',ruta,'{"size":450,"eTag":"v1"}',operador);
 INSERT INTO public.documentos_embarque(id,organization_id,embarque_id,nombre,estado,archivo)
 VALUES(doc,org,embarque,'Acuse de entrega','Recibido',ruta);
 datos:=jsonb_build_object('fecha',octubre+19,'documento',doc,'alcance','Entrega hasta almacén',
   'motivo','Acuse firmado por destinatario','revision',0,'solicitud',gen_random_uuid());
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',operador,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.embarque_terminacion(org,embarque,datos); RAISE EXCEPTION 'Piloto inactivo';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL ROLE postgres;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended)
  VALUES(org,'AAA010101AAA',octubre,'revoked',true,true);
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.embarque_terminacion(emp2,embarque,datos); RAISE EXCEPTION 'Empresa incorrecta';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.embarque_terminacion(org,otro,datos); RAISE EXCEPTION 'Soporte de otro embarque';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_SERVICIO_SOPORTE' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.embarque_terminacion(org,embarque,datos||jsonb_build_object('fecha',public.fecha_negocio_mx()+1));
   RAISE EXCEPTION 'Fecha futura';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_SERVICIO_DATOS' THEN RAISE; END IF; END;
 resultado:=public.embarque_terminacion(org,embarque,datos);
 SET LOCAL TIME ZONE 'America/Mexico_City';
 IF (public.embarque_terminacion(org,embarque,datos)->>'vigente') IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Huella depende de la zona horaria'; END IF;
 SET LOCAL TIME ZONE 'UTC';
 IF resultado IS DISTINCT FROM public.embarque_terminacion(org,embarque,datos) OR resultado->>'vigente'<>'true'
 THEN RAISE EXCEPTION 'Reintento inconsistente'; END IF;
 BEGIN
   PERFORM public.embarque_terminacion(org,embarque,datos||jsonb_build_object('solicitud',gen_random_uuid()));
   RAISE EXCEPTION 'Revisión obsoleta';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_SERVICIO_CAMBIO' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.embarque_margen_servicio(org,octubre); RAISE EXCEPTION 'Operador obtuvo margen';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',contador,'role','authenticated')::text,true);
 BEGIN
   PERFORM public.embarque_terminacion(org,embarque,datos); RAISE EXCEPTION 'Contador documentó fin del servicio';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 resultado:=public.embarque_margen_servicio(org,octubre);
 IF resultado#>>'{filas,0,estado}' IS DISTINCT FROM 'sin_factura' OR resultado->>'utilidad' IS NOT NULL
  OR resultado#>>'{pendientes,cantidad}' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Omisión no señalada %',resultado; END IF;
 SET LOCAL ROLE postgres;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.facturas(id,organization_id,embarque_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
   metodo_pago,fecha_emision,fecha_vencimiento,estado)
  VALUES(factura,org,embarque,cliente,'Prueba','C13-INGRESO',1000,0,1000,'MXN','PPD',nov+6,dic+5,'Borrador');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
  VALUES(factura,org,embarque,'Transporte',1,1000,1000,'MXN');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=factura;
 resultado:=public.embarque_margen_servicio(org,octubre);
 IF resultado#>>'{filas,0,estado}' IS DISTINCT FROM 'incompleto' OR resultado->>'utilidad' IS NOT NULL
 THEN RAISE EXCEPTION 'No estimar utilidad sin costo %',resultado; END IF;
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo) VALUES(proveedor,org,'Prueba','Logistico','Naviera');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
  embarque_id,folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,estado_aprobacion)
 VALUES(costo,org,proveedor,'Prueba',categoria,embarque,'TEST-C13','EX-123',nov+2,dic,'MXN',400,0,400,'Vigente','aprobada');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cta,org,'Prueba','BBVA','MXN',1000,octubre);
 SET LOCAL ROLE authenticated;
 recibo:=(public.registrar_pago_factura_atomico(factura,dic+2,1000,'MXN',1,1000,'03','C13','',0,cta,gen_random_uuid())->>'pago_id')::uuid;
 resultado:=public.embarque_margen_servicio(org,octubre);
 IF (resultado->>'utilidad')::numeric IS DISTINCT FROM 600 OR (resultado->>'margen')::numeric IS DISTINCT FROM 60
  OR resultado#>>'{filas,0,facturacion,0}' IS DISTINCT FROM (nov+6)::text
  OR resultado#>>'{filas,0,cobros,0}' IS DISTINCT FROM (dic+2)::text
  OR resultado#>'{filas,0,banco}' IS DISTINCT FROM '[]'::jsonb
  OR resultado#>'{filas,0,rep}' IS DISTINCT FROM '[]'::jsonb
  OR jsonb_array_length(public.embarque_margen_servicio(org,nov)->'filas')<>0
 THEN RAISE EXCEPTION 'Corte incorrecto %',resultado; END IF;
 SET LOCAL ROLE postgres;
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cta,'c13','prueba','demo',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,org,cta,'MXN',dic+3,'C13','Abono',1000,'demo','c13',1,actor,'c13');
 INSERT INTO public.banco_aplicaciones(id,evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
 SELECT vinculo,linea,m.id,1000,'Conciliado',actor,gen_random_uuid() FROM public.bbva_movimientos m WHERE m.pago_factura_id=recibo;
 IF public.embarque_margen_servicio(org,octubre)#>>'{filas,0,banco,0}' IS DISTINCT FROM (dic+3)::text
 THEN RAISE EXCEPTION 'El abono no corresponde al estado bancario'; END IF;
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud,reverso)
 SELECT linea,m.id,1000,'Revertir',actor,gen_random_uuid(),vinculo FROM public.bbva_movimientos m WHERE m.pago_factura_id=recibo;
 IF public.embarque_margen_servicio(org,octubre)#>'{filas,0,banco}' IS DISTINCT FROM '[]'::jsonb
 THEN RAISE EXCEPTION 'Un vínculo revertido se mostró como confirmado'; END IF;
 UPDATE storage.objects SET metadata='{"size":456,"eTag":"v2"}' WHERE name=ruta AND bucket_id='documentos';
 resultado:=public.embarque_margen_servicio(org,octubre);
 IF resultado#>>'{filas,0,estado}' IS DISTINCT FROM 'soporte' OR resultado->>'utilidad' IS NOT NULL
 THEN RAISE EXCEPTION 'El archivo cambió'; END IF;
 resultado:=public.embarque_terminacion(org,embarque,datos||jsonb_build_object('solicitud',gen_random_uuid(),
   'revision',1,'fecha',nov,'motivo','Se sustituyó el acuse y se verificó la fecha'));
 IF jsonb_array_length(resultado->'historial')<>2 OR jsonb_array_length(public.embarque_margen_servicio(org,octubre)->'filas')<>0
  OR (public.embarque_margen_servicio(org,nov)->>'utilidad')::numeric IS DISTINCT FROM 600
  OR NOT EXISTS(SELECT FROM public.pagos_factura p WHERE p.id=recibo AND p.fecha_pago=dic+2)
  OR NOT EXISTS(SELECT FROM public.embarques e WHERE e.id=embarque AND e.estado='Entregado')
 THEN RAISE EXCEPTION 'La corrección cambió el historial o la operación'; END IF;
END $test$;
ROLLBACK;
