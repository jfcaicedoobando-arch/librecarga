-- Lectura MCP con credencial real del laboratorio y sin escritura económica.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
#variable_conflict use_variable
DECLARE
 org uuid:=gen_random_uuid(); otra uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid();
 cuenta uuid:=gen_random_uuid(); ajena uuid:=gen_random_uuid(); movimiento uuid:=gen_random_uuid();
 ene uuid:=gen_random_uuid(); feb uuid:=gen_random_uuid(); abr uuid:=gen_random_uuid();
 may uuid:=gen_random_uuid(); jun uuid:=gen_random_uuid(); jul uuid:=gen_random_uuid();
 linea uuid:=gen_random_uuid(); intento uuid:=gen_random_uuid(); hash text;
 contenido jsonb; extra jsonb; periodo jsonb; detalle jsonb; argumentos jsonb; cursor_id text;
 aplicacion uuid:=gen_random_uuid(); saldo_previo numeric;
 remesa jsonb; propuesta jsonb; lote jsonb; escritura text;
 segundo_movimiento uuid:=gen_random_uuid(); partidas jsonb;
BEGIN
 IF has_function_privilege('authenticated','public._mcp_cobertura_bancaria(uuid,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','public._mcp_detalle_bancario(uuid,jsonb)','EXECUTE')
   OR has_function_privilege('anon','public._mcp_consulta_0220(uuid,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','public._mcp_detalle_linea_bancaria(public.banco_evidencias)','EXECUTE')
 THEN RAISE EXCEPTION 'Consulta interna expuesta'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba de cobertura'),(otra,'Empresa ajena');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(org,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,numero_cuenta,saldo_inicial,fecha_saldo_inicial)
   VALUES(cuenta,org,'Prueba','BBVA','MXN','0000012345',5000,'2026-01-01'),
         (ajena,otra,'Ajena','BBVA','MXN','0000067890',4500,'2026-01-01');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(org,'AAA010101AAA','2026-01-01','paused',true,false,false,'prueba','vinculo-de-prueba');
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   SELECT cuenta,x.id,'ABC','ruta-privada.pdf',actor FROM unnest(ARRAY['ene','feb','abr','may','jun','jul']) x(id);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,
   version,entregada,motivo_retiro)
   SELECT x.id,org,cuenta,x.digest,'MXN',x.desde::date,x.hasta::date,'prueba','AAA010101AAA',
     sha256(convert_to('vinculo-de-prueba','UTF8')),3,x.entregada,x.retiro
   FROM (VALUES(ene,'ene','2026-01-01','2026-01-31',3,NULL),(feb,'feb','2026-02-01','2026-02-28',2,NULL),
     (abr,'abr','2026-04-01','2026-04-30',3,'Se retiró el archivo equivocado'),
     (may,'may','2026-05-01','2026-05-31',1,NULL),(jun,'jun','2026-06-01','2026-06-30',3,NULL),
     (jul,'jul','2026-07-04','2026-07-20',3,NULL)) x(id,digest,desde,hasta,entregada,retiro);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
   archivo,huella,ocurrencia,autor,origen)
 SELECT CASE WHEN i=1 THEN linea ELSE gen_random_uuid() END,org,cuenta,'MXN',date '2026-01-01'+i,
   'INSTRUCCION PRIVADA','TEXTO PRIVADO',CASE WHEN i=1 THEN 10000 ELSE 1 END,'ruta-privada.pdf',
   'fixture-'||i,1,actor,'ene' FROM generate_series(1,11) i;
 SELECT jsonb_build_object('opening',5000,'closing',15010,'credits',10010,'debits',0,'creditCount',11,'debitCount',0,
   'lines',jsonb_agg(jsonb_build_object('id',b.id,'date',b.fecha,'amount',b.importe) ||
     CASE WHEN b.id=linea THEN '{"settlementDate":"2026-01-03"}'::jsonb ELSE '{}'::jsonb END ORDER BY b.fecha))
   INTO contenido FROM public.banco_evidencias b WHERE b.cuenta_id=cuenta;
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(ene,3,'manual','verified',contenido,actor,now()),
   (feb,3,'manual','verified','{"opening":15010,"closing":15010,"credits":0,"debits":0,"creditCount":0,"debitCount":0,"lines":[]}',actor,NULL),
   (abr,3,'manual','withdrawn',NULL,actor,now()),(may,3,'original','received',NULL,actor,NULL),
   (jun,3,'manual','review','{"lines":[{"date":""}]}',actor,now()),
   (jul,3,'manual','verified','{"opening":15010,"closing":15010,"credits":0,"debits":0,"creditCount":0,"debitCount":0,"lines":[]}',actor,now());
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
   VALUES(movimiento,org,cuenta,'2026-01-02','INSTRUCCION PRIVADA','Auxiliar',7000,0,movimiento::text,actor);
 INSERT INTO public.banco_aplicaciones(id,evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
   VALUES(aplicacion,linea,movimiento,7000,'Clasificado',actor,intento);
 saldo_previo:=public.saldo_cuenta_bancaria(cuenta);
 SET LOCAL ROLE authenticated;
 SELECT encode(sha256(convert_to(public.mcp_erp(org,'crear','{"preparar":false}')->>'token','UTF8')),'hex') INTO hash;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 argumentos:=jsonb_build_object('vista','cobertura','inicio','2026-01-01','fin','2026-07-31');
 periodo:=public.mcp_servicio(hash,'consultar',argumentos);
 IF jsonb_path_query_array(periodo,'$.meses[*].estado')<>jsonb_build_array('verificado_con_movimientos',
   'verificado_sin_movimientos','sin_evidencia','retirado','recibido','en_revision','verificado_parcial')
   OR periodo#>>'{meses,0,documentos,0,filas}' IS DISTINCT FROM '11'
   OR periodo#>>'{meses,1,documentos,0,filas}' IS DISTINCT FROM '0'
   OR periodo#>>'{meses,1,documentos,0,acuse}' IS NOT NULL
   OR periodo#>>'{meses,0,documentos,0,acuse}' IS NULL
   OR periodo#>>'{meses,5,documentos,0,filas}' IS NOT NULL
   OR periodo#>>'{meses,0,documentos,0,cierre}' IS DISTINCT FROM '15010'
   OR periodo::text LIKE '%0000012345%' OR periodo::text LIKE '%ruta-privada%'
 THEN RAISE EXCEPTION 'Cobertura no distingue estados %',periodo; END IF;
 BEGIN
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('cuenta',ajena));
   RAISE EXCEPTION 'Cuenta ajena aceptada';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 argumentos:=jsonb_build_object('vista','detalle_bancario','cuenta',cuenta,'statementId',ene,'version',3);
 detalle:=public.mcp_servicio(hash,'consultar',argumentos);
 extra:=public.mcp_servicio(hash,'consultar',argumentos||'{"vista":"resumen_bancario"}');
 IF jsonb_array_length(extra->'renglones') IS DISTINCT FROM 11
   OR extra#>>'{renglones,0,aplicado}' IS DISTINCT FROM '7000.00'
   OR extra#>>'{renglones,0,pendiente}' IS DISTINCT FROM '3000.00'
   OR extra::text LIKE '%PRIVAD%' THEN RAISE EXCEPTION 'Resumen incompleto %',extra; END IF;
 extra:=public.mcp_servicio(hash,'consultar',jsonb_build_object('cuenta',cuenta,'inicio','2026-01-02','fin','2026-01-02'));
 IF extra#>>'{filas,0,estado}' IS DISTINCT FROM 'parcial'
   OR extra#>>'{filas,0,vigentes,0}' IS DISTINCT FROM movimiento::text
   THEN RAISE EXCEPTION 'No distingue aplicación y sugerencia %',extra; END IF;
 extra:=public.mcp_servicio(hash,'consultar','{"vista":"envios","inicio":"2026-01-01","fin":"2026-01-31"}');
 IF extra->>'estado' IS DISTINCT FROM 'paused' OR extra::text LIKE '%vinculo-de-prueba%'
   THEN RAISE EXCEPTION 'Estado de envío %',extra; END IF;
 cursor_id:=detalle->>'siguienteCursor';
 IF detalle#>>'{renglones,0,source_id}' IS DISTINCT FROM linea::text
   OR detalle#>>'{renglones,0,fecha}' IS DISTINCT FROM '2026-01-02'
   OR detalle#>>'{renglones,0,fechaLiquidacion}' IS DISTINCT FROM '2026-01-03'
   OR detalle#>>'{renglones,1,fechaLiquidacion}' IS NOT NULL
   OR detalle#>>'{renglones,0,aplicado}' IS DISTINCT FROM '7000.00'
   OR detalle#>>'{renglones,0,pendiente}' IS DISTINCT FROM '3000.00'
   OR detalle#>>'{renglones,0,estado}' IS DISTINCT FROM 'parcial'
   OR detalle#>>'{renglones,1,estado}' IS DISTINCT FROM 'sin_aplicar'
   OR detalle->>'total' IS DISTINCT FROM '11' OR jsonb_array_length(detalle->'renglones')<>10
   OR cursor_id IS NULL OR detalle::text LIKE '%PRIVAD%'
 THEN RAISE EXCEPTION 'Cruces o paginación incorrectos %',detalle; END IF;
 detalle:=public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('cursor',cursor_id));
 IF jsonb_array_length(detalle->'renglones')<>1 OR detalle#>>'{renglones,0,fecha}' IS DISTINCT FROM '2026-01-12'
   OR detalle->>'siguienteCursor' IS NOT NULL THEN RAISE EXCEPTION 'Cursor omitió o repitió líneas %',detalle; END IF;
 BEGIN
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('statementId',feb,'cursor',cursor_id));
   RAISE EXCEPTION 'Se aceptó cursor de otro documento';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('cursor',split_part(cursor_id,':',2)));
   RAISE EXCEPTION 'Un identificador de renglón se aceptó como cursor';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('version',2,'cursor',cursor_id));
   RAISE EXCEPTION 'Se aceptó cursor de otra versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor)
   VALUES(ene,4,'manual','verified',contenido,actor);
 UPDATE public.banco_estados SET version=4 WHERE id=ene;
 SET LOCAL ROLE service_role;
 argumentos:=argumentos||'{"version":4}'::jsonb;
 BEGIN
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('cursor',cursor_id));
   RAISE EXCEPTION 'Se aceptó el cursor anterior con el nuevo número de versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
 detalle:=public.mcp_servicio(hash,'consultar',argumentos);
 IF detalle->>'version' IS DISTINCT FROM '4' OR detalle->>'siguienteCursor' IS NULL
   OR detalle->>'siguienteCursor'=cursor_id OR detalle#>>'{renglones,0,source_id}' IS DISTINCT FROM linea::text
 THEN RAISE EXCEPTION 'El cambio de versión no reinició la lectura'; END IF;
 SET LOCAL ROLE postgres;
 INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud,reverso)
   VALUES(linea,movimiento,7000,'Revisión',actor,gen_random_uuid(),aplicacion);
 SET LOCAL ROLE service_role;
 detalle:=public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('linea',linea));
 IF detalle#>>'{renglones,0,aplicado}' IS DISTINCT FROM '0'
   OR detalle#>>'{renglones,0,estado}' IS DISTINCT FROM 'sin_aplicar'
   OR detalle#>>'{renglones,0,cantidadReversas}' IS DISTINCT FROM '1'
 THEN RAISE EXCEPTION 'La reversa no se refleja %',detalle; END IF;
 SET LOCAL ROLE postgres;
 IF public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo_previo
   OR EXISTS(SELECT FROM public.mcp_solicitudes s WHERE s.cuenta=cuenta)
 THEN RAISE EXCEPTION 'La consulta cambió el auxiliar o preparó una solicitud'; END IF;
 -- Dos vínculos parciales sobre la misma línea consumen el importe una sola vez.
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
 VALUES(segundo_movimiento,org,cuenta,'2026-01-06','Remesa-2','Auxiliar',2000,0,segundo_movimiento::text,actor);
 saldo_previo:=public.saldo_cuenta_bancaria(cuenta);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 SELECT encode(sha256(convert_to(public.mcp_erp(org,'crear','{"preparar":true}')->>'token','UTF8')),'hex') INTO escritura;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 remesa:=argumentos||jsonb_build_object('accion','vinculos','clave',gen_random_uuid(),'modo','remesa','motivo','Revisar remesa',
   'partidas',jsonb_build_array(jsonb_build_object('linea',linea,'movimiento',movimiento,'importe',7000),
     jsonb_build_object('linea',linea,'movimiento',segundo_movimiento,'importe',2000)));
 remesa:=remesa-'vista';
 BEGIN
   PERFORM public.mcp_servicio(hash,'preparar',remesa);
   RAISE EXCEPTION 'Credencial de lectura preparó la remesa';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_servicio(escritura,'preparar',jsonb_set(remesa,'{partidas,0,importe}','7000.01'));
   RAISE EXCEPTION 'Aceptó una asignación mayor al saldo';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_IMPORTE' THEN RAISE; END IF; END;
 propuesta:=public.mcp_servicio(escritura,'preparar',remesa);
 IF propuesta IS DISTINCT FROM public.mcp_servicio(escritura,'preparar',remesa)
   OR (propuesta#>>'{resumen,remanenteRemesa}')::numeric IS DISTINCT FROM 1000
 THEN RAISE EXCEPTION 'No recuperó la misma remesa %',propuesta; END IF;
 BEGIN
   PERFORM public.mcp_servicio(escritura,'preparar',remesa||jsonb_build_object('clave',gen_random_uuid()));
   RAISE EXCEPTION 'Creó propuesta duplicada';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 IF (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.evidencia_id=linea)<>2
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo_previo
 THEN RAISE EXCEPTION 'Preparar cambió la conciliación'; END IF;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 detalle:=public.mcp_erp(org,'aprobar',jsonb_build_object(
   'cuenta',cuenta,'id',propuesta->>'id','version',propuesta->>'version','motivo','Soporte revisado'));
 IF jsonb_array_length(detalle#>'{acuse,vinculos}') IS DISTINCT FROM 2
   OR detalle#>>'{acuse,estado}' IS DISTINCT FROM 'registrada'
 THEN RAISE EXCEPTION 'Falta acuse de la remesa %',detalle; END IF;
 SET LOCAL ROLE postgres;
 IF public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo_previo
   OR (SELECT sum(a.importe) FROM public.banco_aplicaciones a WHERE a.solicitud=(propuesta->>'id')::uuid)<>9000
 THEN RAISE EXCEPTION 'Confirmar remesa modificó el auxiliar'; END IF;
 -- El lote de importes exactos deja ambas líneas disponibles si se devuelve.
 WITH movimientos AS (
   INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,
     abono,cargo,hash_dedupe,importado_por)
     SELECT b.id,org,cuenta,b.fecha,b.referencia,'Auxiliar',1,0,b.id::text,actor
     FROM public.banco_evidencias b WHERE b.cuenta_id=cuenta AND b.fecha BETWEEN '2026-01-03' AND '2026-01-04'
     RETURNING id
 )
 SELECT jsonb_agg(jsonb_build_object('linea',m.id,'movimiento',m.id)) INTO partidas FROM movimientos m;
 lote:=remesa||jsonb_build_object('clave',gen_random_uuid(),'modo','exactos','motivo','Cruces exactos','partidas',partidas);
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 propuesta:=public.mcp_servicio(escritura,'preparar',lote);
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 detalle:=public.mcp_erp(org,'devolver',jsonb_build_object(
   'cuenta',cuenta,'id',propuesta->>'id','version',propuesta->>'version','motivo','Revisar de nuevo'));
 IF detalle#>>'{acuse,estado}' IS DISTINCT FROM 'devuelta' THEN RAISE EXCEPTION 'No se devolvió el lote'; END IF;
 SET LOCAL ROLE postgres;
 IF EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.solicitud=(propuesta->>'id')::uuid)
 THEN RAISE EXCEPTION 'Devolver ejecutó un cruce'; END IF;
END $prueba$;
ROLLBACK;
