BEGIN;
CREATE FUNCTION pg_temp.comprobar_pdf(cuenta uuid,datos jsonb)
RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE cotejo jsonb:=public.banco_estado_pdf(cuenta,'cotejar',datos);
BEGIN
 IF cotejo->>'resultado' IS DISTINCT FROM 'sin_fuente' THEN RAISE EXCEPTION 'Sin dictamen de lectura'; END IF;
 RETURN public.banco_estado_pdf(cuenta,'lectura',datos||jsonb_build_object('decision',jsonb_build_object(
  'firma',cotejo->>'firma','confirmo',true,'acepto',true,'motivo','Prueba de captura manual revisada en el original')));
END $$;
DO $test$
DECLARE
 org uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); mx uuid:=gen_random_uuid(); usd uuid:=gen_random_uuid();
 cliente uuid:=gen_random_uuid(); embarque uuid:=gen_random_uuid(); factura uuid:=gen_random_uuid(); pago uuid:=gen_random_uuid();
 datos jsonb; original jsonb; a jsonb; b jsonb; otra jsonb; remesa jsonb; linea jsonb; apunte jsonb; solicitud jsonb;
 turno int; previo numeric; pago_previo jsonb; factura_previa jsonb; fecha jsonb:='{"inicio":"2026-10-01","fin":"2026-10-31"}';
BEGIN
 IF has_function_privilege('authenticated','public.banco_traspaso(public.banco_evidencias,text,jsonb,date)','EXECUTE')
   OR has_function_privilege('anon','public.banco_version_linea(public.banco_evidencias,uuid)','EXECUTE')
   THEN RAISE EXCEPTION 'Ayudantes expuestos'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba del auxiliar');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(mx,org,'Cuenta MXN','BBVA','11223344','MXN',10000,'2026-10-01'),
       (usd,org,'Cuenta USD','Banco BASE','22334455','USD',100,'2026-10-01');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
 VALUES(org,'AAA010101AAA','2026-01-01','paused',true,'qa','prueba');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);

 -- La apertura del PDF difiere del auxiliar. La recepción y verificación no crean ajustes.
 original:=public.banco_estado_pdf(mx,'recibir',jsonb_build_object('desde','2026-10-01','hasta','2026-10-31',
   'base64',encode(convert_to('%PDF-1.7 synthetic %%EOF','UTF8'),'base64')));
 datos:='{"status":"verified","bank":"BBVA","accountLast4":"3344","currency":"MXN","from":"2026-10-01","to":"2026-10-31",
   "opening":12500,"closing":10540,"credits":40,"debits":2000,"creditCount":1,"debitCount":1,"pages":1,"readPages":[1]}';
 datos:=datos||jsonb_build_object('lines',jsonb_build_array(
   jsonb_build_object('id',gen_random_uuid(),'amount',-2000,'reference','T-1','description','Salida','page',1,'date','2026-10-05'),
   jsonb_build_object('id',gen_random_uuid(),'amount',40,'reference','QA-COBRO','description','Entrada','page',1,'date','2026-10-29')));
 PERFORM pg_temp.comprobar_pdf(mx,jsonb_build_object('id',original->>'id','version',1,'origen','manual','lectura',datos));
 -- Si una pestaña corrige el documento durante la lectura, ni la versión vieja ni una nueva
 -- petición automática con la versión actual pueden reemplazar el cotejo manual.
 FOR turno IN 1..2 LOOP
   BEGIN
     PERFORM public.banco_estado_pdf(mx,'lectura',jsonb_build_object('id',original->>'id','version',turno,'origen','ia',
       'lectura',datos||'{"status":"review","closing":25}'));
     RAISE EXCEPTION 'Lectura automática sustituyó una corrección manual';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_VERSION' THEN RAISE; END IF; END;
 END LOOP;
 IF (SELECT count(*) FROM public.banco_versiones WHERE estado_id=(original->>'id')::uuid)<>2 OR
    NOT EXISTS (SELECT FROM public.banco_versiones WHERE estado_id=(original->>'id')::uuid AND version=2
       AND origen='manual' AND autor=actor AND lectura=datos)
   THEN RAISE EXCEPTION 'Cambió la revisión manual o su autor'; END IF;
 BEGIN
   PERFORM public.banco_estado_pdf(usd,'descargar',jsonb_build_object('id',original->>'id'));
   RAISE EXCEPTION 'Descarga del original a través de otra cuenta';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
 datos:=public.banco_operar(mx,'revisar',fecha);
 IF datos->'aperturas' IS DISTINCT FROM '[{"desde":"2026-10-01","banco":12500,"auxiliar":10000}]'::jsonb OR
   EXISTS (SELECT FROM public.bbva_movimientos WHERE cuenta_bancaria_id=mx) THEN RAISE EXCEPTION 'Apertura ajustada'; END IF;
 a:=datos#>'{filas,0}';
 remesa:=fecha||'{"archivo":"aux.csv","original":"QUJD","moneda":"USD","filas":[
   {"fecha":"2026-10-06","cargo":0,"abono":100,"referencia":"T-2","concepto":"Entrada"}]}'::jsonb;
 BEGIN
   PERFORM public.banco_operar(mx,'recibir',remesa||'{"moneda":"MXN"}');
   RAISE EXCEPTION 'Aceptó CSV solapado con PDF';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_DUPLICADO' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(usd,'recibir',remesa);

 -- El traspaso verifica dos cuentas y tipo de cambio. No crea movimientos y se puede separar con motivo.
 b:=public.banco_operar(mx,'contrapartes',jsonb_build_object('linea',a->>'id'))->0;
 IF b->>'cuenta' IS DISTINCT FROM 'Cuenta USD' THEN RAISE EXCEPTION 'No se encontró el otro extremo'; END IF;
 solicitud:=jsonb_build_object('linea',a->>'id','versionLinea',a->>'versionLinea','contraparte',b->>'id',
   'versionOtra',b->>'versionLinea','detalle','Orden de traspaso','tipoCambio',21);
 BEGIN
   PERFORM public.banco_operar(mx,'traspasar',solicitud);
   RAISE EXCEPTION 'Compensó dos monedas';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_TC' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(mx,'traspasar',solicitud||'{"tipoCambio":20}');
 otra:=public.banco_operar(usd,'revisar',fecha)#>'{filas,0}';
 IF otra#>>'{revision,contraparte}' IS DISTINCT FROM a->>'id' OR otra#>>'{revision,tipo_cambio}' IS DISTINCT FROM '20'
   THEN RAISE EXCEPTION 'No existe par simétrico'; END IF;
 BEGIN
   PERFORM public.banco_operar(usd,'clasificar',jsonb_build_object('linea',b->>'id','naturaleza','Capital','soporte','Acta',
     'detalle','Otra naturaleza','aclaracion',false));
   RAISE EXCEPTION 'Rompió la pareja con una sola revisión';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_TRASPASO' THEN RAISE; END IF; END;
 a:=public.banco_operar(mx,'revisar',fecha)#>'{filas,0}';
 PERFORM public.banco_operar(mx,'separar',solicitud||jsonb_build_object('versionLinea',a->>'versionLinea','detalle','Orden equivocada'));
 IF public.banco_operar(usd,'revisar',fecha)#>>'{filas,0,revision,aclaracion}' IS DISTINCT FROM 'true'
    OR EXISTS (SELECT FROM public.bbva_movimientos WHERE organization_id=org)
   THEN RAISE EXCEPTION 'Separación alteró el auxiliar o dejó par activo'; END IF;
 FOREACH otra IN ARRAY ARRAY['"Comisión bancaria"'::jsonb,'"IVA bancario"','"Anticipo"','"Activo"'] LOOP
   PERFORM public.banco_operar(mx,'clasificar',jsonb_build_object('linea',a->>'id','naturaleza',otra,
     'soporte','Orden bancaria','detalle','Revisar con despacho','aclaracion',true));
 END LOOP;

 FOREACH otra IN ARRAY ARRAY['"Préstamo"'::jsonb,'"Capital"','"Reintegro"'] LOOP
   PERFORM public.banco_operar(usd,'clasificar',jsonb_build_object('linea',b->>'id','naturaleza',otra,
     'soporte',CASE WHEN otra='"Capital"' THEN 'Acta' ELSE 'Contrato' END,
     'detalle','Entrada identificada sin venta','aclaracion',false));
   IF public.banco_operar(usd,'revisar',fecha)#>'{filas,0,revision,naturaleza}' IS DISTINCT FROM otra
     THEN RAISE EXCEPTION 'Naturaleza de entrada perdida'; END IF;
 END LOOP;
 IF EXISTS (SELECT FROM public.bbva_movimientos WHERE organization_id=org)
    OR EXISTS (SELECT FROM public.facturas WHERE organization_id=org)
    OR EXISTS (SELECT FROM public.pagos_factura WHERE organization_id=org)
    OR EXISTS (SELECT FROM public.lp_outbox outbox WHERE outbox.org=(SELECT organization_id FROM public.cuentas_bancarias WHERE id=mx))
   THEN RAISE EXCEPTION 'La clasificación produjo efectos contables'; END IF;

 -- Cobro existente y REP timbrado el mes siguiente.
 -- El cobro previo es un dato de prueba creado por el propietario del laboratorio.
 PERFORM set_config('request.jwt.claims','{}',true);
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,org,'Cliente QA','cliente@example.test');
 INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
   VALUES(embarque,org,cliente,'DEMO-2026-718563','Marítimo','Importación','Confirmado',20);
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
   moneda,subtotal,iva,total,estado,metodo_pago)
   VALUES(factura,org,cliente,'Cliente QA','LC-REP-01',embarque,'2026-10-05','2026-11-05','MXN',100,16,116,'Borrador','PPD');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
   VALUES(factura,org,embarque,'Flete',1,100,100,'MXN');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=factura;
 INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
   monto_aplicado_factura,forma_pago,cuenta_bancaria_id,referencia)
   VALUES(pago,org,factura,'2026-10-29',40,'MXN',1,40,'Transferencia',mx,'QA-COBRO');
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,referencia,abono,pago_factura_id,origen)
   VALUES(org,mx,'2026-10-29','qa-cobro-'||pago,'Cobro existente','QA-COBRO',40,pago,'sistema');
 UPDATE public.pagos_factura SET estado_rep='Timbrado',serie_rep='R',folio_rep=1,uuid_rep=gen_random_uuid()::text,
   timbrado_rep_en='2026-11-04 12:00:00-06' WHERE id=pago;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SELECT to_jsonb(p) INTO STRICT pago_previo FROM public.pagos_factura p WHERE p.id=pago;
 SELECT to_jsonb(f) INTO STRICT factura_previa FROM public.facturas f WHERE f.id=factura;
 previo:=public.saldo_cuenta_bancaria(mx);
 datos:=public.banco_operar(mx,'revisar',fecha);
 linea:=datos#>'{filas,1}';
 apunte:=datos#>'{movimientos,0}';
 IF apunte->>'referencia' IS DISTINCT FROM 'QA-COBRO' THEN RAISE EXCEPTION 'Falta el apunte del cobro'; END IF;
 solicitud:=jsonb_build_object('solicitud',gen_random_uuid(),'partidas',jsonb_build_array(jsonb_build_object(
   'linea',linea->>'id','versionLinea',linea->>'versionLinea','movimiento',apunte->>'id',
   'version',apunte->>'version','versionSaldo',apunte->>'versionSaldo','importe',40,'motivo','Cobro identificado')));
 -- El servidor consulta la membresía al confirmar aunque la sesión global siga siendo de contador.
 DELETE FROM public.organization_members WHERE organization_id=org AND user_id=actor;
 BEGIN
   PERFORM public.banco_operar(mx,'confirmar',solicitud);
   RAISE EXCEPTION 'La sesión confirmó después de retirar la membresía';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
 IF NOT EXISTS (SELECT FROM public.banco_revision WHERE evidencia_id=(b->>'id')::uuid AND autor=actor AND naturaleza='Capital')
   OR EXISTS (SELECT FROM public.banco_aplicaciones WHERE evidencia_id=(linea->>'id')::uuid)
   THEN RAISE EXCEPTION 'La revocación cambió el historial'; END IF;
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 -- Se modifica el apunte real tras obtener la propuesta. Cada excepción esperada revierte su cambio local.
 FOREACH otra IN ARRAY ARRAY['"saldo"'::jsonb,'"importe"','"referencia"'] LOOP
   BEGIN
     UPDATE public.bbva_movimientos SET
       saldo=CASE WHEN otra='"saldo"' THEN coalesce(saldo,0)+1 ELSE saldo END,
       abono=CASE WHEN otra='"importe"' THEN abono+1 ELSE abono END,
       referencia=CASE WHEN otra='"referencia"' THEN 'OTRA-REFERENCIA' ELSE referencia END
     WHERE id=(apunte->>'id')::uuid;
     IF NOT FOUND THEN RAISE EXCEPTION 'Falta el movimiento modificado'; END IF;
     PERFORM public.banco_operar(mx,'confirmar',solicitud);
     RAISE EXCEPTION 'Confirmó tras cambio de %',otra;
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN
   PERFORM public.banco_operar(mx,'confirmar',jsonb_set(solicitud,'{partidas,0,versionSaldo}','"desactualizada"'));
   RAISE EXCEPTION 'Saldo anterior admitido';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(mx,'clasificar',jsonb_build_object('linea',linea->>'id','naturaleza','Reintegro',
    'soporte','Contrato','detalle','Previo al ERP','aclaracion',false,'historica',true));
 BEGIN
   PERFORM public.banco_operar(mx,'confirmar',solicitud);
   RAISE EXCEPTION 'Confirmó tras reclasificación';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.banco_operar(mx,'confirmar',solicitud#-'{partidas,0,versionLinea}');
   RAISE EXCEPTION 'Confirmó histórica';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_HISTORICA' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(mx,'clasificar',jsonb_build_object('linea',linea->>'id','naturaleza','Cobro',
    'soporte','CFDI','detalle','Cobro local','aclaracion',false));
 linea:=public.banco_operar(mx,'revisar',fecha)#>'{filas,1}';
 solicitud:=jsonb_set(solicitud,'{partidas,0,versionLinea}',linea->'versionLinea');
 PERFORM public.banco_operar(mx,'confirmar',solicitud);
 PERFORM public.banco_operar(mx,'confirmar',solicitud);
 linea:=public.banco_operar(mx,'revisar',fecha)#>'{filas,1}';
 IF jsonb_array_length(linea->'vinculos')<>1 OR linea#>>'{historial,0,cobros,0,fechaPago}' IS DISTINCT FROM '2026-10-29'
    OR left(linea#>>'{historial,0,cobros,0,timbrado}',10) IS DISTINCT FROM '2026-11-04'
    OR previo IS DISTINCT FROM public.saldo_cuenta_bancaria(mx)
    OR pago_previo IS DISTINCT FROM (SELECT to_jsonb(p) FROM public.pagos_factura p WHERE p.id=pago)
    OR factura_previa IS DISTINCT FROM (SELECT to_jsonb(f) FROM public.facturas f WHERE f.id=factura)
   THEN RAISE EXCEPTION 'Vincular duplicó cobro o alteró REP, cartera o saldo'; END IF;
 solicitud:=jsonb_build_object('solicitud',gen_random_uuid(),'partidas',jsonb_build_array(
   jsonb_build_object('vinculo',linea#>>'{vinculos,0,id}','motivo','Referencia incorrecta')));
 PERFORM public.banco_operar(mx,'revertir',solicitud);
 linea:=public.banco_operar(mx,'revisar',fecha)#>'{filas,1}';
 IF jsonb_array_length(linea->'historial')<>2 OR jsonb_array_length(linea->'vinculos')<>0 OR
    NOT EXISTS (SELECT FROM jsonb_array_elements(linea->'historial') x WHERE x->>'autor'=actor::text
      AND x->>'motivo'='Referencia incorrecta' AND x->>'reverso' IS NOT NULL)
   THEN RAISE EXCEPTION 'Faltan reversión, motivo o autor'; END IF;
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
   VALUES(org,'contabilidad','cierre_periodo_fecha','"2026-10-31"')
   ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
 BEGIN
   PERFORM public.banco_operar(mx,'clasificar',jsonb_build_object('linea',linea->>'id','naturaleza','Capital',
     'soporte','Acta','detalle','Depósito','aclaracion',false));
   RAISE EXCEPTION 'Aceptó un cambio en periodo cerrado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PERIODO_CERRADO' THEN RAISE; END IF; END;
END $test$;

-- Corte intermedio, meses vacíos, rectificaciones selectivas y baja posterior a la fecha del auxiliar.
DO $cortes$
<<cortes>>
DECLARE
 empresa uuid:=gen_random_uuid(); persona uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid();
 previa uuid:=gen_random_uuid(); actual uuid:=gen_random_uuid(); movimiento uuid:=gen_random_uuid(); antes uuid:=gen_random_uuid();
 periodo jsonb:='{"inicio":"2026-08-01","fin":"2026-08-31"}';
 agosto jsonb; lectura jsonb; septiembre jsonb; vacio jsonb; datos jsonb; intento jsonb; enlace uuid; modificada jsonb;
BEGIN
 PERFORM set_config('request.jwt.claims','{}',true);
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Prueba de continuidad');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(persona,persona||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,persona,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(persona,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Cuenta de prueba','BBVA','11229999','MXN',100,'2026-08-06');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
 VALUES(empresa,'AAA010101AAA','2026-01-01','paused',true,'cortes','prueba');
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,hash_dedupe,referencia,abono,deleted_at)
 VALUES(antes,empresa,cuenta,'2026-08-05',antes::text,'PRE',10,null),
       (movimiento,empresa,cuenta,'2026-08-06',movimiento::text,'DIA',5,null),
       (gen_random_uuid(),empresa,cuenta,'2026-08-25',gen_random_uuid()::text,'BAJA',20,'2026-09-04 14:00:00+00');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',persona,'role','authenticated')::text,true);

 agosto:=public.banco_estado_pdf(cuenta,'recibir',jsonb_build_object('desde','2026-08-01','hasta','2026-08-31',
   'base64',encode(convert_to('%PDF-1.7 agosto prueba %%EOF','UTF8'),'base64')));
 lectura:='{"status":"verified","bank":"BBVA","currency":"MXN","accountLast4":"9999","from":"2026-08-01",
   "to":"2026-08-31","opening":90,"closing":105,"credits":15,"debits":0,"creditCount":2,"debitCount":0,
   "pages":1,"readPages":[1]}'::jsonb||jsonb_build_object('lines',jsonb_build_array(
   jsonb_build_object('id',previa,'date','2026-08-05','amount',10,'description','Anterior','reference','PRE','page',1),
   jsonb_build_object('id',actual,'date','2026-08-06','amount',5,'description','Vigente','reference','DIA','page',1)));
 agosto:=jsonb_build_object('id',agosto->>'id','version',1,'origen','manual');
 PERFORM pg_temp.comprobar_pdf(cuenta,agosto||jsonb_build_object('lectura',lectura));
 datos:=public.banco_operar(cuenta,'revisar',periodo);
 IF datos#>'{aperturas,0}' IS DISTINCT FROM
     '{"desde":"2026-08-01","compararDesde":"2026-08-06","banco":100,"aperturaPdf":90,"auxiliar":100}'::jsonb
    OR datos->>'inicioIntercambio' IS DISTINCT FROM '2026-01-01'
    OR jsonb_array_length(datos->'filas')<>2 OR jsonb_array_length(datos->'movimientos')<>1
    OR datos#>>'{movimientos,0,id}' IS DISTINCT FROM movimiento::text THEN RAISE EXCEPTION 'Corte parcial incorrecto'; END IF;

 -- Rechazar el enlace de evidencia anterior y el de un apunte previo aunque se fuerce una remesa.
 intento:=jsonb_build_object('solicitud',gen_random_uuid(),'modo','remesa','partidas',jsonb_build_array(
    jsonb_build_object('linea',previa,'movimiento',movimiento,'version',datos#>>'{movimientos,0,version}',
      'importe',5,'motivo','Cotejar comprobante')));
 BEGIN
   PERFORM public.banco_operar(cuenta,'confirmar',intento);
   RAISE EXCEPTION 'Aplicó evidencia anterior';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_HISTORICA' THEN RAISE; END IF; END;
 intento:=jsonb_set(intento,'{partidas,0,linea}',to_jsonb(actual));
 BEGIN
   PERFORM public.banco_operar(cuenta,'confirmar',jsonb_set(intento,'{partidas,0,movimiento}',to_jsonb(antes)));
   RAISE EXCEPTION 'Aplicó apunte anterior';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_HISTORICA' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(cuenta,'confirmar',intento-'modo');
 SELECT id INTO STRICT enlace FROM public.banco_aplicaciones WHERE evidencia_id=actual;

 -- La fila del día inicial conserva su vínculo y su identificador al corregir otra.
 modificada:=jsonb_set(lectura,'{lines,0,description}','"Anterior corregida"');
 PERFORM pg_temp.comprobar_pdf(cuenta,agosto||jsonb_build_object('version',2,'lectura',modificada));
 IF NOT EXISTS (SELECT FROM public.banco_aplicaciones WHERE id=enlace AND evidencia_id=actual)
    OR NOT EXISTS (SELECT FROM public.banco_evidencias WHERE id=previa AND concepto='Anterior corregida')
    OR NOT EXISTS (SELECT FROM public.banco_versiones v WHERE v.estado_id=(agosto->>'id')::uuid AND v.version=2 AND v.lectura=cortes.lectura)
 THEN RAISE EXCEPTION 'La rectificación alteró otra línea o su historial'; END IF;
 modificada:=jsonb_set(modificada,'{lines,1,reference}','"DIA2"');
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',agosto||jsonb_build_object('version',3,'lectura',modificada));
   RAISE EXCEPTION 'Modificó una fila vinculada';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_APLICADO' THEN RAISE; END IF; END;
 PERFORM public.banco_operar(cuenta,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),
   'partidas',jsonb_build_array(jsonb_build_object('vinculo',enlace,'motivo','Error en el original'))));
 PERFORM pg_temp.comprobar_pdf(cuenta,agosto||jsonb_build_object('version',3,'lectura',modificada));
 IF (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=actual)<>2
    OR NOT EXISTS(SELECT FROM public.banco_revision WHERE evidencia_id=actual AND aclaracion)
 THEN RAISE EXCEPTION 'Falta historial o revisión tras la reversión'; END IF;

 septiembre:=public.banco_estado_pdf(cuenta,'recibir',jsonb_build_object('desde','2026-09-01','hasta','2026-09-30',
    'base64',encode(convert_to('%PDF-1.7 septiembre prueba %%EOF','UTF8'),'base64')));
 septiembre:=jsonb_build_object('id',septiembre->>'id','version',1,'origen','manual');
 vacio:=lectura||'{"from":"2026-09-01","to":"2026-09-30","opening":111,"closing":111,"credits":0,"creditCount":0,"lines":[]}';
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',septiembre||jsonb_build_object('lectura',vacio));
   RAISE EXCEPTION 'Aceptó salto al mes vacío';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_CONTINUIDAD' THEN RAISE; END IF; END;
 vacio:=vacio||'{"opening":105,"closing":105}';
 PERFORM pg_temp.comprobar_pdf(cuenta,septiembre||jsonb_build_object('lectura',vacio));
 datos:=public.banco_operar(cuenta,'revisar','{"inicio":"2026-09-01","fin":"2026-09-30"}');
 IF datos#>'{aperturas,0}' IS DISTINCT FROM
    '{"desde":"2026-09-01","banco":105,"auxiliar":105,"alCorte":125}'::jsonb OR datos->'filas'<>'[]'::jsonb
 THEN RAISE EXCEPTION 'Baja posterior al cierre no explicada'; END IF;
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',agosto||jsonb_build_object('version',4,
     'lectura',modificada||'{"opening":91,"closing":106}'::jsonb));
   RAISE EXCEPTION 'Alteró el cierre anterior al mes vacío';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_CONTINUIDAD' THEN RAISE; END IF; END;
END $cortes$;
ROLLBACK;
