-- Ejercicio local con dos facturas en una remesa exacta. Ningún UUID o PDF real.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
  empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
  cuenta uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); v_estado uuid:=gen_random_uuid();
  f1 uuid:=gen_random_uuid(); f2 uuid:=gen_random_uuid(); pruebas bigint;
  fecha_lab date:=public.fecha_negocio_mx()-1; lote uuid; pago uuid; movimiento uuid; version_linea text;
  peticion jsonb; vista jsonb; prueba jsonb; confirmado jsonb; respuesta jsonb; aviso text;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Fletes del laboratorio QA');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'lote-qa@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'contador');
  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'Laboratorio Delta','delta@example.test');
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
    metodo_pago,fecha_emision,fecha_vencimiento,estado)
    SELECT id,empresa,cliente,'Laboratorio Delta',folio,importe,0,importe,'MXN','PPD',fecha_lab,fecha_lab+30,'Borrador'
    FROM (VALUES(f1,'QA-A',500),(f2,'QA-B',128.50)) t(id,folio,importe);
  INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
    SELECT id,empresa,'Transporte local',1,total,total,'MXN' FROM public.facturas WHERE id IN(f1,f2);
  UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id IN(f1,f2);
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
    VALUES(cuenta,empresa,'Cobros de ensayo','BBVA','MXN',0,fecha_lab-30,true);
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
    VALUES(empresa,'AAA010101AAA',fecha_lab-10,'paused',true,'prueba','clave-sintetica');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  respuesta:=public.registrar_pago_cliente_lote(jsonb_build_object('cliente_id',cliente,'fecha_pago',fecha_lab,
    'moneda','MXN','forma_pago','03','importe_recibido',628.50,'cuenta_bancaria_id',cuenta,'request_id',gen_random_uuid(),
    'renglones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',500),jsonb_build_object('factura_id',f2,'monto',128.50))));
  SET LOCAL ROLE postgres;
  lote:=(respuesta->>'lote_id')::uuid;
  SELECT id INTO STRICT pago FROM public.pagos_factura WHERE lote_id=lote AND factura_id=f2;
  SELECT id INTO STRICT movimiento FROM public.bbva_movimientos WHERE pago_factura_lote_id=lote;
  INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta,'qa-lote','ABC','qa.pdf',actor);
  INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
    VALUES(v_estado,empresa,cuenta,'qa-lote','MXN',fecha_lab,fecha_lab,'prueba','AAA010101AAA',sha256(convert_to('clave-sintetica','UTF8')),1,1);
  INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
    archivo,huella,ocurrencia,autor,origen)
    VALUES(linea,empresa,cuenta,'MXN',fecha_lab,'QA-01','Abono',628.50,'qa.pdf','mov-qa',1,actor,'qa-lote');
  INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
    VALUES(v_estado,1,'manual','verified',jsonb_build_object('opening',0,'closing',628.50,'credits',628.50,
      'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
      'id',linea,'date',fecha_lab,'amount',628.50))),actor,now());
  SELECT public.banco_version_linea(e) INTO version_linea FROM public.banco_evidencias e WHERE e.id=linea;

  aviso:=encode(convert_to('%PDF-1.7 prueba de aviso %%EOF','UTF8'),'base64');
  SELECT count(*) INTO pruebas FROM public.lp_outbox WHERE org=empresa;
  SELECT jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),'partidas',jsonb_build_array(
    jsonb_build_object('linea',linea,'movimiento',m.id,'importe',628.50,'motivo','Revisión del reparto',
      'version',m.xmin::text,'versionLinea',version_linea,'versionSaldo',public.banco_version_saldo(m,0))))
  INTO peticion FROM public.bbva_movimientos m WHERE m.id=movimiento;
  confirmado:=peticion||jsonb_build_object('versionLinea',version_linea,'version',1,'archivo',aviso,
    'motivo','Cotejada transferencia sintética');
  SET LOCAL ROLE authenticated;
  FOREACH prueba IN ARRAY ARRAY[jsonb_build_object('archivo',encode(convert_to('%PDF-1.0 Sin final de documento','UTF8'),'base64')),
     jsonb_build_object('version',2), jsonb_build_object('versionLinea','cambio'),
     jsonb_build_object('partidas',jsonb_build_array(jsonb_build_object('movimiento',gen_random_uuid(),'importe',1))),
     jsonb_build_object('partidas',(peticion->'partidas')||(peticion->'partidas'))] LOOP
    BEGIN
      PERFORM public.banco_expediente_cobro(linea,'guardar',confirmado||prueba);
      RAISE EXCEPTION 'Se aceptó información inválida';
    EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT IN ('LC_BANCO_REVISAR','LC_BANCO_ARCHIVO') THEN RAISE; END IF;
    END;
  END LOOP;
  BEGIN
    PERFORM public.banco_expediente_cobro(linea,'confirmar',peticion);
    RAISE EXCEPTION 'Aceptó remesa sin soporte';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF;
  END;
  PERFORM public.banco_expediente_cobro(linea,'guardar',confirmado);
  -- Un lote de dos cobros sigue siendo una sola partida del auxiliar.
  -- Hasta que el usuario elige el aviso, la ruta genérica también se bloquea.
  BEGIN
    PERFORM public.banco_operar(cuenta,'confirmar',peticion);
    RAISE EXCEPTION 'Se confirmó el lote indivisible sin fijar su aviso';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_AVISO' THEN RAISE; END IF; END;
  PERFORM public.banco_expediente_cobro(linea,'guardar',confirmado);
  vista:=public.banco_expediente_cobro(linea,'consultar','{}');
  IF jsonb_array_length(vista->'historial')<>1 OR jsonb_array_length(vista#>'{historial,0,desglose}')<>2
    OR public.banco_expediente_cobro(linea,'descargar',vista#>'{historial,0}') IS DISTINCT FROM to_jsonb(aviso)
    THEN RAISE EXCEPTION 'No se conservó el original o su desglose'; END IF;
  SET LOCAL ROLE postgres;
  IF EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=linea)
    OR (SELECT count(*) FROM public.lp_outbox WHERE org=empresa)<>pruebas
    OR has_table_privilege('authenticated','public.banco_expedientes_cobro','SELECT,INSERT,UPDATE,DELETE')
    OR has_function_privilege('anon','public.banco_expediente_cobro(uuid,text,jsonb)','EXECUTE')
    OR has_function_privilege('authenticated','public._ag09_soporte(uuid,uuid[])','EXECUTE')
    THEN RAISE EXCEPTION 'Cambio de datos o permisos indebidos'; END IF;
  INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
    SELECT estado_id,2,origen,'verified',lectura,autor,now() FROM public.banco_versiones WHERE estado_id=v_estado;
  UPDATE public.banco_estados SET version=2 WHERE id=v_estado;
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.banco_expediente_cobro(linea,'confirmar',peticion);
    RAISE EXCEPTION 'Aceptó PDF sustituido';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF;
  END;
  PERFORM public.banco_expediente_cobro(linea,'guardar',confirmado||jsonb_build_object('version',2));
  vista:=public.banco_expediente_cobro(linea,'consultar','{}');
  IF jsonb_array_length(vista->'historial')<>2 THEN RAISE EXCEPTION 'Se perdió historial'; END IF;
  BEGIN
    PERFORM public.banco_expediente_cobro(linea,'confirmar',peticion||jsonb_build_object('avisoId',vista#>>'{historial,1,id}'));
    RAISE EXCEPTION 'Aceptó un aviso anterior';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF;
  END;
  peticion:=peticion||jsonb_build_object('avisoId',vista#>>'{historial,0,id}');
  respuesta:=public.banco_expediente_cobro(linea,'confirmar',peticion);
  IF respuesta->>'ok' IS DISTINCT FROM 'true' OR respuesta IS DISTINCT FROM public.banco_expediente_cobro(linea,'confirmar',peticion)
    THEN RAISE EXCEPTION 'Confirmación repetida'; END IF;
  SET LOCAL ROLE postgres;
  IF (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=linea)<>1
    OR (SELECT count(*) FROM public.pagos_factura WHERE lote_id=lote)<>2 THEN RAISE EXCEPTION 'Se duplicó el cobro'; END IF;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',gen_random_uuid(),'role','authenticated')::text,true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.banco_expediente_cobro(linea,'descargar',vista#>'{historial,0}');
    RAISE EXCEPTION 'Se abrió el PDF a terceros';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF;
  END;
END $test$;
ROLLBACK;
