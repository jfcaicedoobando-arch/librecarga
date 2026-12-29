-- Ejercicio local con dos facturas y un cargo ignorado. Ningún UUID o PDF real.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
  empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
  cuenta uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado uuid:=gen_random_uuid();
  f1 uuid:=gen_random_uuid(); f2 uuid:=gen_random_uuid(); ajuste uuid:=gen_random_uuid();
  fecha_lab date:=public.fecha_negocio_mx()-1; lote uuid; pago uuid; movimiento uuid; version_linea text;
  fac uuid; timbre uuid; original text; egreso text; datos jsonb; vinculo jsonb; lectura jsonb; cola bigint;
  peticion jsonb; vista jsonb; prueba jsonb; confirmado jsonb; respuesta jsonb; saldo numeric;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Elogistix');
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'lote-qa@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'contador');
  INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente,empresa,'Laboratorio Delta','delta@example.test','BBB010101BBB');
  INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(empresa,'empresa','rfc','"AAA010101AAA"')
    ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
  -- Reproducir el archivo antiguo, anterior al guard de TC. Se restablece
  -- antes de toda consulta, cotejo, vista previa y confirmación.
  ALTER TABLE public.facturas DISABLE TRIGGER trg_factura_tc_dof_obligatorio;
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,tipo_cambio,
    metodo_pago,fecha_emision,fecha_vencimiento,estado)
    SELECT id,empresa,cliente,'Laboratorio Delta',folio,importe,0,importe,'USD',1,null,fecha_lab,fecha_lab+30,'Borrador'
    FROM (VALUES(f1,'937',500),(f2,'938',128.50)) t(id,folio,importe);
  ALTER TABLE public.facturas ENABLE TRIGGER trg_factura_tc_dof_obligatorio;
  INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda,tipo_iva)
    SELECT id,empresa,'Transporte local',1,total,total,'USD','no_objeto' FROM public.facturas WHERE id IN(f1,f2);
  UPDATE public.facturas SET estado='Emitida' WHERE id IN(f1,f2);
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
    VALUES(cuenta,empresa,'Cobros de ensayo','BBVA','USD',0,fecha_lab-30,true);
  INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
    VALUES(empresa,'AAA010101AAA',fecha_lab-10,'paused',true,'prueba','clave-sintetica');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  ALTER TABLE public.pagos_factura DISABLE TRIGGER trg_pagos_factura_monto_convertido;
  SET LOCAL ROLE authenticated;
  respuesta:=public.registrar_pago_cliente_lote(jsonb_build_object('cliente_id',cliente,'fecha_pago',fecha_lab,
    'moneda','USD','tipo_cambio_usd',17.1387,'forma_pago','03','importe_recibido',628.50,'cuenta_bancaria_id',cuenta,'request_id',gen_random_uuid(),
    'renglones',jsonb_build_array(jsonb_build_object('factura_id',f1,'monto',500),jsonb_build_object('factura_id',f2,'monto',128.50))));
  SET LOCAL ROLE postgres;
  lote:=(respuesta->>'lote_id')::uuid;
  UPDATE public.pagos_factura SET tipo_cambio=1 WHERE lote_id=lote;
  ALTER TABLE public.pagos_factura ENABLE TRIGGER trg_pagos_factura_monto_convertido;
  SELECT count(*) INTO cola FROM public.lp_outbox WHERE org=empresa;
  FOREACH fac IN ARRAY ARRAY[f1,f2] LOOP
    timbre:=gen_random_uuid();
    SELECT format($xml$<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" TipoDeComprobante="I" Fecha="%sT14:00:00"
      Folio="%s" Total="%s" MetodoPago="PPD" TipoCambio="17.01" Moneda="USD" Sello="demo" FormaPago="99">
      <cfdi:Emisor Rfc="AAA010101AAA"/><cfdi:Receptor Rfc="BBB010101BBB" UsoCFDI="G03"/>
      <cfdi:Conceptos><cfdi:Concepto ObjetoImp="01" Importe="%s" Descripcion="Prueba"/></cfdi:Conceptos>
      <cfdi:Complemento><t:TimbreFiscalDigital xmlns:t="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="%s"
        SelloSAT="ejemplo" SelloCFD="demo" FechaTimbrado="%sT14:00:01"/></cfdi:Complemento>
      </cfdi:Comprobante>$xml$,fecha_lab,f.numero,f.total,f.total,timbre,fecha_lab) INTO original
      FROM public.facturas f WHERE f.id=fac;
    SET LOCAL ROLE authenticated;
    datos:=jsonb_build_object('xml',original,'fuente','SAT','corte',public.fecha_negocio_mx(),
      'vigente',true,'completo',true,'pendientes',false,'soporte','Revisión integral de la prueba');
    vista:=public.ag09_fiscal(fac,'vista',datos);
    PERFORM public.ag09_fiscal(fac,'vincular',datos||jsonb_build_object('revision',vista->>'revision'));
    SET LOCAL ROLE postgres;
  END LOOP;
  IF (SELECT count(*) FROM public.lp_outbox WHERE org=empresa)<>cola THEN RAISE EXCEPTION 'El cotejo generó envíos'; END IF;
  SELECT id INTO STRICT pago FROM public.pagos_factura WHERE lote_id=lote AND factura_id=f2;
  SELECT id INTO STRICT movimiento FROM public.bbva_movimientos WHERE pago_factura_lote_id=lote;
  INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,concepto,cargo,hash_dedupe,estado_conciliacion,motivo_ignorar)
    VALUES(ajuste,empresa,cuenta,fecha_lab,'Ajuste de redondeo',0.50,'ajuste-qa','Ignorado','Diferencia en cobro');
  INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta,'qa-lote','ABC','qa.pdf',actor);
  INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
    VALUES(estado,empresa,cuenta,'qa-lote','USD',fecha_lab,fecha_lab,'prueba','AAA010101AAA',sha256(convert_to('clave-sintetica','UTF8')),1,1);
  INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
    archivo,huella,ocurrencia,autor,origen)
    VALUES(linea,empresa,cuenta,'USD',fecha_lab,'QA-01','Abono',628,'qa.pdf','mov-qa',1,actor,'qa-lote');
  INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
    VALUES(estado,1,'manual','verified',jsonb_build_object('opening',0,'closing',628,'credits',628,
      'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
      'id',linea,'date',fecha_lab,'amount',628))),actor,now());
  SELECT public.banco_version_linea(e) INTO version_linea FROM public.banco_evidencias e WHERE e.id=linea;
  saldo:=public.saldo_cuenta_bancaria(cuenta);
  IF saldo<>628 THEN RAISE EXCEPTION 'El cargo ignorado debe descontarse del saldo'; END IF;
  -- La comparación es opcional y no altera los campos de los clientes anteriores.
  peticion:=jsonb_build_object('cuenta',cuenta,'fecha',fecha_lab,'vista','lote_cobro','lote',lote);
  vista:=public._mcp_consulta(empresa,peticion);
  IF vista?'diferenciaBanco' OR (vista->>'diferencia')::numeric IS DISTINCT FROM 0
    THEN RAISE EXCEPTION 'Asignó una línea de banco implícita'; END IF;
  peticion:=peticion||jsonb_build_object('statementId',estado,'linea',linea,'version',1);
  respuesta:=public._mcp_consulta(empresa,peticion);
  IF respuesta->>'bloqueo' IS DISTINCT FROM vista->>'bloqueo'
    OR (respuesta->>'diferencia')::numeric IS DISTINCT FROM 0
    OR (respuesta->>'diferenciaBanco')::numeric IS DISTINCT FROM 0.50
    OR (respuesta->>'importeBanco')::numeric IS DISTINCT FROM 628
    OR (respuesta->>'remanenteBanco')::numeric IS DISTINCT FROM 628
    OR respuesta#>>'{ajustes,0,movimiento}' IS DISTINCT FROM ajuste::text
    OR respuesta#>>'{ajustes,0,ajusteElegible}' IS DISTINCT FROM 'true'
    OR respuesta#>>'{ajustes,0,estadoConciliacion}' IS DISTINCT FROM 'Ignorado'
    THEN RAISE EXCEPTION 'No distingue el cuadre de lote del cotejo bancario'; END IF;
  BEGIN
    PERFORM public._mcp_consulta(empresa,peticion-'linea');
    RAISE EXCEPTION 'Comparó sin renglón elegido';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_DATOS' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public._mcp_consulta(empresa,peticion||'{"version":2}');
    RAISE EXCEPTION 'Comparó con una versión distinta';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public._mcp_consulta(empresa,peticion||jsonb_build_object('linea',gen_random_uuid()));
    RAISE EXCEPTION 'Comparó con una línea ajena';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SET LOCAL ROLE authenticated;
  peticion:=jsonb_build_object('accion','previsualizar','cuenta',cuenta,'pago',pago,'ajuste',ajuste,'tratamiento','nc',
    'motivo','Bonificación por diferencia confirmada en el desglose del cliente');
  vista:=public.banco_corregir_lote(linea,movimiento,peticion);
  IF vista->>'soporte' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Falta comprobante'; END IF;
  PERFORM public.banco_expediente_cobro(linea,'guardar',jsonb_build_object('versionLinea',version_linea,
    'version',1,'motivo','Desglose confirmado por el ordenante','archivo',encode(convert_to('%PDF-1.4 ficha de prueba %%EOF','UTF8'),'base64'),
    'partidas',jsonb_build_array(jsonb_build_object('movimiento',movimiento,'importe',628))));
  vista:=public.banco_corregir_lote(linea,movimiento,peticion);
  IF vista->>'soporte'<>'true' OR vista->>'verificado'<>'true' OR (vista->>'diferencia')::numeric<>0.50
    THEN RAISE EXCEPTION 'Vista incompleta'; END IF;
  confirmado:=peticion||jsonb_build_object('accion','confirmar','solicitud',gen_random_uuid(),'autorizarAjuste',true,'version',vista->>'version');
  FOREACH prueba IN ARRAY ARRAY[jsonb_build_object('ajuste',null),jsonb_build_object('autorizarAjuste',false),
    jsonb_build_object('version','obsoleta'),jsonb_build_object('motivo',''),jsonb_build_object('cuenta',gen_random_uuid()),
    jsonb_build_object('pago',gen_random_uuid()),jsonb_build_object('tratamiento','saldo')] LOOP
    BEGIN
      PERFORM public.banco_corregir_lote(linea,movimiento,confirmado||prueba);
      RAISE EXCEPTION 'Se aceptó una solicitud incompatible';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM NOT IN ('AG09_AJUSTE','AG09_CUENTA','AG09_VERSION','AG09_SOLICITUD','AG09_REPARTO') THEN RAISE; END IF;
    END;
  END LOOP;
  SET LOCAL ROLE postgres;
  IF EXISTS(SELECT FROM public.banco_correcciones_lote WHERE organization_id=empresa)
    OR (SELECT monto FROM public.pagos_factura WHERE id=pago)<>128.50 THEN RAISE EXCEPTION 'La vista modificó datos'; END IF;
  BEGIN
    UPDATE public.lp_outbox SET attempts=1 WHERE org=empresa AND source='lot:'||lote;
    SET LOCAL ROLE authenticated;
    PERFORM public.banco_corregir_lote(linea,movimiento,confirmado);
    RAISE EXCEPTION 'Aceptó póliza en proceso';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG09_DEPENDENCIAS' THEN RAISE; END IF; END;
  BEGIN
    UPDATE public.organization_members SET role='auxiliar_contable' WHERE organization_id=empresa AND user_id=actor;
    SET LOCAL ROLE authenticated;
    PERFORM public.banco_corregir_lote(linea,movimiento,peticion);
    RAISE EXCEPTION 'Permitió acceso a un perfil no autorizado';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG09_PERMISO' THEN RAISE; END IF; END;
  BEGIN
    INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
      VALUES(empresa,'contabilidad','cierre_periodo_fecha',to_jsonb(fecha_lab));
    SET LOCAL ROLE authenticated;
    PERFORM public.banco_corregir_lote(linea,movimiento,confirmado);
    RAISE EXCEPTION 'Permitió modificar un periodo cerrado';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG09_PERIODO' THEN RAISE; END IF; END;
  SET LOCAL ROLE authenticated;
  respuesta:=public.banco_corregir_lote(linea,movimiento,confirmado);
  BEGIN
    PERFORM public.banco_corregir_lote(linea,movimiento,confirmado||jsonb_build_object('motivo','Otra instrucción'));
    RAISE EXCEPTION 'Reutilizó una solicitud distinta';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'AG09_SOLICITUD' THEN RAISE; END IF; END;
  IF respuesta->>'estado'<>'registrado' OR respuesta IS DISTINCT FROM public.banco_corregir_lote(linea,movimiento,confirmado)
    THEN RAISE EXCEPTION 'Reintento no idempotente'; END IF;
  SET LOCAL ROLE postgres;
  IF public._ag09_historial_lote(linea)#>>'{0,folio}' IS DISTINCT FROM '938'
    OR public._ag09_propuesta_nc(f2)->>'moneda' IS DISTINCT FROM 'USD' THEN RAISE EXCEPTION 'Falta historial'; END IF;
  IF NOT EXISTS(SELECT FROM public.pagos_factura WHERE id=pago AND tipo_cambio=1
    AND diferencia_cambiaria_mxn=round(128*(17.1387-17.01),4)) THEN RAISE EXCEPTION 'Revisar valuación'; END IF;
  IF public.saldo_cuenta_bancaria(cuenta)<>saldo OR public.lp_bank_at(empresa,cuenta,fecha_lab)<>saldo
    OR public._saldo_factura_calc(f1)<>0 OR public._saldo_factura_calc(f2)<>0.50
    OR (SELECT monto FROM public.pagos_factura WHERE id=pago)<>128
    OR (SELECT monto_total FROM public.pagos_factura_lote WHERE id=lote)<>628
    OR EXISTS(SELECT FROM public.factura_notas_credito WHERE factura_id=f2)
    OR NOT EXISTS(SELECT FROM public.bbva_movimientos WHERE id=ajuste AND deleted_by=actor AND deleted_at IS NOT NULL)
    OR NOT EXISTS(SELECT FROM public.banco_correcciones_lote c WHERE c.factura_id=f2 AND c.tratamiento='nc'
      AND (c.originales#>>'{lote,monto_total}')::numeric=628.50)
    OR (SELECT count(*) FROM public.banco_aplicaciones WHERE movimiento_id=movimiento AND evidencia_id=linea AND importe=628)<>1
    OR NOT EXISTS(SELECT FROM public.lp_connections WHERE org=empresa AND state='paused')
    OR EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa AND (status<>'queued' OR attempts>0))
    THEN RAISE EXCEPTION 'Revisar auditoría, banco, cartera o pausa'; END IF;
  BEGIN
    UPDATE public.pagos_factura SET monto=127 WHERE id=pago;
    RAISE EXCEPTION 'Otro importe heredó el TC de la corrección';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE 'LC_PAGO_TC_NO_VERIFICABLE%' THEN RAISE; END IF; END;

  -- El borrador y el XML no saldan la cartera. Aplicar no modifica el banco.
  SET LOCAL ROLE authenticated;
  egreso:=replace(replace(replace(replace(replace(replace(replace(replace(original,
    'TipoDeComprobante="I"','TipoDeComprobante="E"'),'PPD','PUE'),'G03','G02'),timbre::text,gen_random_uuid()::text),
    'Folio="938"','Folio="19"'),'128.50','0.50'),'FormaPago="99"','FormaPago="15"'),
    '<cfdi:Emisor',format('<cfdi:CfdiRelacionados TipoRelacion="01"><cfdi:CfdiRelacionado UUID="%s"/></cfdi:CfdiRelacionados><cfdi:Emisor',timbre));
  datos:=datos||jsonb_build_object('xml',egreso);
  vista:=public.ag09_fiscal(f2,'vista',datos);
  vinculo:=public.ag09_fiscal(f2,'vincular',datos||jsonb_build_object('revision',vista->>'revision'));
  IF public.saldo_factura_bruto(f2)<>0.50 THEN RAISE EXCEPTION 'Aplicó una NC al cotejar'; END IF;
  lectura:=public.ag09_fiscal(f2,'leer','{}');
  PERFORM public.ag09_fiscal(f2,'aplicar',jsonb_build_object('id',vinculo->>'documento','linea',1,
    'revision',lectura->>'revision','autorizar',true,'soporte','Bonificación autorizada de prueba'));
  SET LOCAL ROLE postgres;
  IF public._saldo_factura_calc(f2)<>0 OR public.saldo_cuenta_bancaria(cuenta)<>saldo OR public._ag09_propuesta_nc(f2) IS NOT NULL
    OR (SELECT count(*) FROM public.factura_notas_credito WHERE factura_id=f2 AND monto=0.50)<>1
    OR EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa AND (status<>'queued' OR attempts>0))
    THEN RAISE EXCEPTION 'Descuadre en la bonificación'; END IF;
END $test$;
ROLLBACK;
