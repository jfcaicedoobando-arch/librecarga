-- Abono de 63,000 con reintegro confirmado. Datos ficticios, sin PAC ni envío.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); persona uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid();
 otra uuid:=gen_random_uuid(); ajeno uuid:=gen_random_uuid(); mov uuid:=gen_random_uuid();
 linea uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid(); vinculo uuid:=gen_random_uuid();
 csv uuid:=gen_random_uuid(); parte_a uuid:=gen_random_uuid(); parte_b uuid:=gen_random_uuid();
 dia date:='2026-12-23'; antes jsonb; resumen jsonb; datos jsonb; apunte jsonb; envios bigint;
BEGIN
 IF has_function_privilege('anon','public.banco_reintegros_conciliados(uuid[])','EXECUTE')
   OR has_function_privilege('service_role','public.banco_reintegros_conciliados(uuid[])','EXECUTE')
   OR has_function_privilege('authenticated','public._banco_reintegro_conciliado(public.bbva_movimientos)','EXECUTE')
 THEN RAISE EXCEPTION 'Permisos de reintegro incorrectos'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'QA Reintegro'),(otra,'QA Otra');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 SELECT id,id||'@example.test','{"skip_auto_org":true}' FROM unnest(ARRAY[persona,ajeno]) AS u(id);
 INSERT INTO public.organization_members(organization_id,user_id,role)
   VALUES(empresa,persona,'contador'),(otra,ajeno,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(persona,'contador'),(ajeno,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
   VALUES(empresa,'AAA010101AAA',dia-30,'paused',true);
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,moneda,fecha_saldo_inicial)
   VALUES(cuenta,empresa,'Banco QA','MXN',dia-30);
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,abono,hash_dedupe,importado_por,referencia,concepto)
   VALUES(mov,empresa,cuenta,dia,63000,'manual-'||mov,persona,'QA','Reintegro QA');
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,'extracto','QA','qa.pdf',persona);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version)
   VALUES(doc,empresa,cuenta,'extracto','MXN',dia,dia,'qa','AAA010101AAA','QA',3);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(linea,empresa,cuenta,'MXN',dia,'QA','Abono QA',63000,'qa.pdf','qa',1,persona,'extracto');
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(linea,'Reintegro','Otro',false,'Extracto QA',persona);
 SELECT to_jsonb(m) INTO STRICT antes FROM public.bbva_movimientos m WHERE m.id=mov;
 SELECT count(*) INTO envios FROM public.lp_outbox WHERE org=empresa;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',persona,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>1 OR EXISTS(SELECT FROM public.banco_reintegros_conciliados(ARRAY[mov]))
 THEN RAISE EXCEPTION 'La clasificación sola no acredita el vínculo'; END IF;
 BEGIN
   PERFORM public.banco_reintegros_conciliados(array_fill(mov,ARRAY[501]));
   RAISE EXCEPTION 'Lote sin límite';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 RESET ROLE;
 INSERT INTO public.banco_aplicaciones(id,evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
   VALUES(vinculo,linea,mov,63000,'Reintegro QA',persona,gen_random_uuid());
 IF public.banco_contar_pendientes_pago()<>1 THEN RAISE EXCEPTION 'Aceptó PDF sin verificar'; END IF;
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(doc,3,'manual','verified',jsonb_build_object('lines',jsonb_build_array(jsonb_build_object(
     'id',linea,'date',dia,'amount',63000))),persona,now());
 SET LOCAL ROLE authenticated;
 IF public.banco_contar_pendientes_pago()<>0 OR
   (SELECT array_agg(movimiento) FROM public.banco_reintegros_conciliados(ARRAY[mov,mov])) IS DISTINCT FROM ARRAY[mov]
 THEN RAISE EXCEPTION 'El auxiliar debe mostrar un solo reintegro resuelto'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',ajeno,'role','authenticated')::text,true);
 IF EXISTS(SELECT FROM public.banco_reintegros_conciliados(ARRAY[mov])) THEN RAISE EXCEPTION 'Acceso de otra empresa'; END IF;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',persona,'role','authenticated')::text,true);
 SELECT public._ag09_apunte(m,63000) INTO STRICT apunte FROM public.bbva_movimientos m WHERE m.id=mov;
 SELECT public._mcp_linea_pagina(e,0,0,NULL) INTO STRICT datos FROM public.banco_evidencias e WHERE e.id=linea;
 resumen:=public._mcp_consulta(empresa,jsonb_build_object('cuenta',cuenta,'inicio',dia,'fin',dia));
 IF NOT apunte @> '{"reintegroConciliado":true,"estadoConciliacion":"Conciliado","elegible":false,"cobros":0,"disponible":0}'
   OR resumen#>'{filas,0,reintegroConciliado}' IS DISTINCT FROM 'true'::jsonb
   OR resumen#>>'{filas,0,estado}' IS DISTINCT FROM 'completo'
   OR resumen#>'{filas,0,vigentes}' IS DISTINCT FROM jsonb_build_array(mov)
   OR resumen#>>'{filas,0,coincidencias}' IS NOT NULL
   OR NOT datos @> '{"reintegroConciliado":true,"pendiente":0,"cantidadAplicaciones":1,"historial":[{"reintegroConciliado":true,"documentos":[]}]}'
   OR datos->'candidatos' IS DISTINCT FROM '[]'::jsonb
   OR (SELECT to_jsonb(m) FROM public.bbva_movimientos m WHERE m.id=mov) IS DISTINCT FROM antes
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=empresa)<>1
   OR (SELECT count(*) FROM public.banco_aplicaciones WHERE movimiento_id=mov)<>1
   OR EXISTS(SELECT FROM public.pagos_factura WHERE organization_id=empresa)
   OR EXISTS(SELECT FROM public.rep_agrupados WHERE organization_id=empresa)
   OR (SELECT count(*) FROM public.lp_outbox WHERE org=empresa)<>envios
 THEN RAISE EXCEPTION 'El vínculo debe coincidir sin movimiento, cobro, REP ni envío adicional'; END IF;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(linea,'Cobro','Otro',false,'Otra naturaleza',persona);
 IF public.banco_contar_pendientes_pago()<>1 THEN RAISE EXCEPTION 'Usó la clasificación anterior'; END IF;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(linea,'Reintegro','Otro',true,'En aclaración',persona);
 IF public.banco_contar_pendientes_pago()<>1 THEN RAISE EXCEPTION 'Ocultó una aclaración'; END IF;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(linea,'Reintegro','Otro',false,'Verificado',persona);
 IF public.banco_contar_pendientes_pago()<>0 THEN RAISE EXCEPTION 'No actualizó la última revisión'; END IF;
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud,reverso)
   VALUES(linea,mov,63000,'Reversión QA',persona,gen_random_uuid(),vinculo);
 SELECT public._mcp_linea_pagina(e,0,0,NULL) INTO STRICT datos FROM public.banco_evidencias e WHERE e.id=linea;
 IF public.banco_contar_pendientes_pago()<>1 OR datos::text LIKE '%reintegroConciliado%'
 THEN RAISE EXCEPTION 'La reversión debe restituir el pendiente'; END IF;
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
   VALUES(linea,mov,62000,'Parcial QA',persona,gen_random_uuid());
 IF public.banco_contar_pendientes_pago()<>1 THEN RAISE EXCEPTION 'Ocultó un reintegro parcial'; END IF;
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
 SELECT linea,mov,250,'Fracción QA',persona,gen_random_uuid() FROM generate_series(1,4);
 SELECT public._mcp_linea_pagina(e,1,0,NULL) INTO STRICT datos FROM public.banco_evidencias e WHERE e.id=linea;
 IF public.banco_contar_pendientes_pago()<>0 OR datos->'reintegroConciliado' IS DISTINCT FROM 'true'::jsonb
   OR EXISTS(SELECT FROM jsonb_array_elements(datos->'historial') h WHERE (h?'reintegroConciliado')<>(h->>'estado'='vigente'))
 THEN RAISE EXCEPTION 'La paginación o las reversas alteraron el total vigente'; END IF;

 -- Dos líneas del original CSV pueden cubrir otro abono. Ambas deben ser reintegros.
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,abono,hash_dedupe,importado_por,referencia,concepto)
   VALUES(csv,empresa,cuenta,dia+1,50,'manual-'||csv,persona,'QA CSV','Abono dividido');
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,'csv','CSV','qa.csv',persona);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
   SELECT id,empresa,cuenta,'MXN',dia+1,'QA CSV','Fracción',importe,'qa.csv',id::text,1,persona,'csv'
     FROM (VALUES(parte_a,20),(parte_b,30)) p(id,importe);
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(parte_a,'Reintegro','Otro',false,'Parte 1',persona),(parte_b,'Otro','Otro',false,'Parte 2',persona);
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
   VALUES(parte_a,csv,20,'Parte 1',persona,gen_random_uuid()),(parte_b,csv,30,'Parte 2',persona,gen_random_uuid());
 IF public.banco_contar_pendientes_pago()<>1 THEN RAISE EXCEPTION 'Ocultó un abono mixto'; END IF;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,detalle,autor)
   VALUES(parte_b,'Reintegro','Otro',false,'Parte 2 verificada',persona);
 IF public.banco_contar_pendientes_pago()<>0 OR
   (SELECT count(*) FROM public.banco_reintegros_conciliados(ARRAY[mov,csv]))<>2
 THEN RAISE EXCEPTION 'No reconoció la suma exacta de los reintegros'; END IF;
END $prueba$;
ROLLBACK;
