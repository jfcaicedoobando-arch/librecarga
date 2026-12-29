-- Dos abonos del mismo día y mismo importe, con referencias ausentes en el auxiliar.
-- Sólo fixtures desechables. La prueba no utiliza documentos, usuarios ni bancos reales.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.rechazar_revision(huella text, datos jsonb, esperado text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.mcp_servicio(huella,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
 RAISE EXCEPTION 'Se aceptó una propuesta inválida';
EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
 IF SQLERRM<>esperado THEN RAISE; END IF;
END $$;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid();
 lineas uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()]; movs uuid[]:=ARRAY[gen_random_uuid(),gen_random_uuid()];
 dia date:=public.fecha_negocio_mx()-10; monto numeric:=500000; origen text:=doc::text;
 huella text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 lectura text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 filas jsonb:='[]'; pares jsonb:='[]'; comun jsonb; clasificar jsonb; pedido jsonb; propuesta jsonb; destino jsonb;
 respuesta jsonb; consulta jsonb; antes numeric; i int;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Revisión individual '||empresa);
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
 VALUES(empresa,'AAA010101AAA',dia-6,'paused',true,'prueba','ensayo',false,false);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 SELECT empresa,actor,public._mcp_perfil(empresa,actor),k,k=huella,now()+interval '1 hour' FROM unnest(ARRAY[huella,lectura]) k;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Banco de prueba','BBVA','MXN',0,dia-5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,origen,convert_to('Sintético','UTF8'),'laboratorio.pdf',actor);
 FOR i IN 1..2 LOOP
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(lineas[i],empresa,cuenta,'MXN',dia,'PRIVADA-'||i,'Préstamo',monto,monto*i,'laboratorio.pdf',lineas[i]::text,1,actor,origen);
   INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
   VALUES(movs[i],empresa,cuenta,dia,'','Auxiliar privado',monto,0,movs[i]::text,actor);
   filas:=filas||jsonb_build_array(jsonb_build_object('id',lineas[i],'date',dia,'amount',monto,'description','Préstamo','reference','PRIVADA-'||i));
   pares:=pares||jsonb_build_array(jsonb_build_object('linea',lineas[i],'movimiento',movs[3-i]));
 END LOOP;
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(doc,empresa,cuenta,origen,'MXN',dia,dia,'ensayo','AAA010101AAA',sha256(convert_to(doc::text,'UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(doc,1,'manual','verified',jsonb_build_object('opening',0,'closing',2*monto,'credits',2*monto,
    'debits',0,'creditCount',2,'debitCount',0,'lines',filas),actor,now());
 antes:=public.saldo_cuenta_bancaria(cuenta);
 comun:=jsonb_build_object('cuenta',cuenta,'statementId',doc,'version',1,'motivo','Observación privada del expediente','clave',gen_random_uuid());
 clasificar:=comun||jsonb_build_object('accion','clasificar','linea',lineas[1],'naturaleza','Préstamo','soporte','Otro');
 pedido:=comun||jsonb_build_object('accion','vinculos_individuales','partidas',pares,'clave',gen_random_uuid());
 PERFORM pg_temp.rechazar_revision(lectura,clasificar,'MCP_ACCESO');
 PERFORM pg_temp.rechazar_revision(huella,clasificar||'{"naturaleza":"Traspaso"}','MCP_DATOS');
 PERFORM pg_temp.rechazar_revision(huella,clasificar||'{"historica":true}','MCP_DATOS');
 PERFORM pg_temp.rechazar_revision(huella,clasificar||'{"version":2}','MCP_VERSION');
 PERFORM pg_temp.rechazar_revision(huella,pedido||jsonb_build_object('cuenta',gen_random_uuid()),'MCP_ACCESO');
 PERFORM pg_temp.rechazar_revision(huella,jsonb_set(pedido,'{partidas,0,movimiento}',to_jsonb(gen_random_uuid())),'MCP_ACCESO');
 PERFORM pg_temp.rechazar_revision(huella,jsonb_set(pedido,'{partidas,0,linea}',to_jsonb(lineas[2])),'MCP_AMBIGUA');
 PERFORM pg_temp.rechazar_revision(huella,jsonb_set(pedido,'{partidas,1,movimiento}',to_jsonb(movs[2])),'MCP_AMBIGUA');
 PERFORM pg_temp.rechazar_revision(huella,jsonb_set(pedido,'{partidas,0,importe}','1'),'MCP_DATOS');
 PERFORM pg_temp.rechazar_revision(huella,pedido||'{"accion":"vinculos","modo":"exactos"}','MCP_AMBIGUA');
 propuesta:=public.mcp_servicio(huella,'preparar',clasificar);
 IF propuesta IS DISTINCT FROM public.mcp_servicio(huella,'preparar',clasificar)
   OR propuesta::text LIKE '%PRIVADA-%' OR propuesta::text LIKE '%Observación privada%'
   OR EXISTS(SELECT FROM public.banco_revision WHERE evidencia_id=ANY(lineas))
 THEN RAISE EXCEPTION 'Preparación de clasificación no segura'; END IF;
 PERFORM pg_temp.rechazar_revision(huella,pedido,'MCP_EXISTENTE');
 destino:=jsonb_build_object('cuenta',cuenta,'id',propuesta->'id','version',propuesta->'version','motivo','Conforme');
 BEGIN
   PERFORM public.mcp_erp(empresa,'aprobar',destino);
   RAISE EXCEPTION 'Falta declaración personal';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 respuesta:=public.mcp_erp(empresa,'aprobar',destino||'{"revisionConfirmada":true}');
 IF respuesta#>>'{acuse,estado}' IS DISTINCT FROM 'registrada' OR respuesta#>>'{acuse,revision}' IS NULL
   OR NOT EXISTS(SELECT FROM public.banco_revision WHERE evidencia_id=lineas[1] AND naturaleza='Préstamo' AND soporte='Otro' AND NOT aclaracion)
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=ANY(lineas))
 THEN RAISE EXCEPTION 'Clasificación incompleta o vínculo inesperado'; END IF;
 propuesta:=public.mcp_servicio(huella,'preparar',pedido);
 IF propuesta IS DISTINCT FROM public.mcp_servicio(huella,'preparar',pedido)
   OR propuesta::text LIKE '%PRIVADA-%' OR propuesta::text LIKE '%Auxiliar privado%' OR propuesta::text LIKE '%Observación privada%'
   OR propuesta#>>'{resumen,partidas,0,estadoReferencia}' IS DISTINCT FROM 'incompleta'
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=ANY(lineas))
 THEN RAISE EXCEPTION 'Preparación individual inválida'; END IF;
 PERFORM pg_temp.rechazar_revision(huella,pedido,'MCP_EXISTENTE');
 destino:=jsonb_build_object('cuenta',cuenta,'id',propuesta->'id','version',propuesta->'version','motivo','Revisión de los dos pares','revisionConfirmada',true);
 BEGIN
   PERFORM public.mcp_erp(empresa,'aprobar',destino||'{"paresConfirmados":[]}');
   RAISE EXCEPTION 'Se omitieron los pares';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 destino:=destino||jsonb_build_object('paresConfirmados',(SELECT jsonb_agg(j ORDER BY (j->>'movimiento')::uuid) FROM jsonb_array_elements(pares) j));
 BEGIN
   PERFORM public.banco_operar(cuenta,'clasificar',jsonb_build_object('linea',lineas[2],'naturaleza','Otro','soporte','Otro','detalle','Cambio externo','aclaracion',false));
   PERFORM public.mcp_erp(empresa,'aprobar',destino);
   RAISE EXCEPTION 'No detectó cambio de versión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 respuesta:=public.mcp_erp(empresa,'aprobar',destino);
 consulta:=public.mcp_servicio(huella,'estado',jsonb_build_object('id',propuesta->'id'));
 IF respuesta IS DISTINCT FROM public.mcp_erp(empresa,'aprobar',destino) OR respuesta#>>'{acuse,estado}' IS DISTINCT FROM 'registrada'
   OR jsonb_array_length(consulta#>'{acuse,vinculos}') IS DISTINCT FROM 2 OR consulta::text LIKE '%PRIVADA-%'
   OR consulta::text LIKE '%Revisión de los dos pares%' OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM antes
   OR (SELECT count(*) FROM public.banco_aplicaciones a WHERE a.evidencia_id=ANY(lineas))<>2
   OR (SELECT count(*) FROM public.banco_aplicaciones a JOIN jsonb_to_recordset(pares) p(linea uuid,movimiento uuid)
     ON p.linea=a.evidencia_id AND p.movimiento=a.movimiento_id WHERE a.importe=monto)<>2
 THEN RAISE EXCEPTION 'Vínculos incompletos, repetidos, cambiados o con efectos de saldo'; END IF;
 PERFORM pg_temp.rechazar_revision(huella,pedido,'MCP_IMPORTE');
END $prueba$;
ROLLBACK;
