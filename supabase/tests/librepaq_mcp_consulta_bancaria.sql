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
 contenido jsonb; periodo jsonb; detalle jsonb; argumentos jsonb; cursor_id text;
 aplicacion uuid:=gen_random_uuid(); saldo_previo numeric;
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
   PERFORM public.mcp_servicio(hash,'consultar',argumentos||jsonb_build_object('version',2,'cursor',cursor_id));
   RAISE EXCEPTION 'Se aceptó cursor de otra versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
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
END $prueba$;
ROLLBACK;
