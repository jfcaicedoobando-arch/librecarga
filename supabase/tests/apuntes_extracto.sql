-- Los importes de la auditoría se ensayan con estados de cuenta sintéticos.
BEGIN;
SET LOCAL ROLE postgres;

CREATE FUNCTION pg_temp.apunte_error(cuenta uuid,accion text,datos jsonb,esperado text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.banco_operar(cuenta,accion,datos);
 RAISE EXCEPTION 'Validación de apunte omitida';
EXCEPTION WHEN raise_exception OR insufficient_privilege THEN
 IF SQLERRM<>esperado THEN RAISE; END IF;
END $$;

DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid();
 mxn uuid:=gen_random_uuid(); doc_mxn uuid:=gen_random_uuid();
 ids uuid[]:=ARRAY(SELECT gen_random_uuid() FROM generate_series(1,7));
 fechas date[]; montos numeric[]:=ARRAY[0.01,0.01,35,-329.84,329.84,56,101];
 refs text[]:=ARRAY['COMP SPEI','COMP SPEI','PRIVADA-035','2716026.0177.01','2740479.0173.01','REVISION','CAMBIO'];
 conceptos text[]:=ARRAY['COMPENSACION POR RETRASO','COMPENSACION POR RETRASO','Ingreso bancario verificado',
   'ORDEN DE PAGO EXTRANJERO','DEV TRANSF INTERNAL EMIT. / 2740479.0173.01 DEV. TRANS. INT. EMITIDA 2716026.01',
   'Partida ambigua','Partida con cambio de candidato'];
 dia date:=public.fecha_negocio_mx()-12; origen text:=doc::text;
 huella text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 lectura text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 estado jsonb:='[]'; estado_mxn jsonb:='[]'; fila jsonb; comun jsonb; pedido jsonb; vista jsonb; aplicado jsonb; propuesta jsonb; destino jsonb;
 aux uuid:=gen_random_uuid(); antes numeric; i int;
BEGIN
 fechas:=ARRAY[dia,dia,dia,dia+1,dia+2,dia+2,dia+2];
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Conciliación desde extracto '||empresa);
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
 VALUES(empresa,'AAA010101AAA',dia-6,'paused',true,'prueba','ensayo',false,false);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 SELECT empresa,actor,public._mcp_perfil(empresa,actor),k,k=huella,now()+interval '1 hour' FROM unnest(ARRAY[huella,lectura]) k;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Cuenta sintética','BBVA','USD',10000,dia-5),
   (mxn,empresa,'Cuenta sintética pesos','BBVA','MXN',2000,dia-5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,origen,convert_to('sintético','UTF8'),'prueba.pdf',actor),
   (mxn,doc_mxn::text,convert_to('sintético pesos','UTF8'),'prueba-mxn.pdf',actor);
 FOR i IN 1..7 LOOP
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(ids[i],empresa,CASE WHEN i<=2 THEN mxn ELSE cuenta END,CASE WHEN i<=2 THEN 'MXN' ELSE 'USD' END,
     fechas[i],refs[i],conceptos[i],montos[i],CASE WHEN i<=2 THEN 2000+0.01*i ELSE 10000 END,
     CASE WHEN i<=2 THEN 'prueba-mxn.pdf' ELSE 'prueba.pdf' END,
     CASE WHEN i=2 THEN ids[1] ELSE ids[i] END::text,CASE WHEN i=2 THEN 2 ELSE 1 END,actor,CASE WHEN i<=2 THEN doc_mxn::text ELSE origen END);
   fila:=jsonb_build_array(jsonb_build_object('id',ids[i],'date',fechas[i],'amount',montos[i],
     'description',conceptos[i],'reference',refs[i]));
   IF i<=2 THEN estado_mxn:=estado_mxn||fila; ELSE estado:=estado||fila; END IF;
 END LOOP;
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(doc,empresa,cuenta,origen,'USD',dia,dia+2,'ensayo','AAA010101AAA',sha256(convert_to(doc::text,'UTF8')),1,1),
   (doc_mxn,empresa,mxn,doc_mxn::text,'MXN',dia,dia,'ensayo','AAA010101AAA',sha256(convert_to(doc_mxn::text,'UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(doc,1,'manual','verified',jsonb_build_object('opening',10000,'closing',10192.00,'credits',521.84,
    'debits',329.84,'creditCount',4,'debitCount',1,'lines',estado),actor,now()),
   (doc_mxn,1,'manual','verified',jsonb_build_object('opening',2000,'closing',2000.02,'credits',0.02,
    'debits',0,'creditCount',2,'debitCount',0,'lines',estado_mxn),actor,now());
 comun:=jsonb_build_object('statementId',doc,'version',1,'motivo','Motivo privado de conciliación con soporte');
 pedido:=comun||jsonb_build_object('statementId',doc_mxn,'naturaleza','Otro','linea',ids[1]);
 PERFORM pg_temp.apunte_error(mxn,'previsualizar_apuntes_extracto',pedido||'{"version":2}','MCP_VERSION');
 PERFORM pg_temp.apunte_error(mxn,'previsualizar_apuntes_extracto',pedido||jsonb_build_object('linea',gen_random_uuid()),'MCP_ACCESO');
 PERFORM pg_temp.apunte_error(mxn,'previsualizar_apuntes_extracto',pedido||'{"importe":0.02}','MCP_DATOS');
 PERFORM pg_temp.apunte_error(mxn,'conciliar_apuntes_extracto',pedido,'MCP_REVISAR');
 IF has_function_privilege('authenticated','public._apuntes_extracto_vista(uuid,uuid,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','public._apuntes_extracto_aplicar(uuid,uuid,jsonb)','EXECUTE')
 THEN RAISE EXCEPTION 'Se expuso una función interna'; END IF;

 -- El centavo se registra una sola vez, aunque se pierda la respuesta.
 vista:=public.banco_operar(mxn,'previsualizar_apuntes_extracto',pedido);
 IF (vista->>'neto')::numeric IS DISTINCT FROM 0.01 OR vista#>>'{partidas,0,movimiento}' IS NOT NULL
   OR vista->>'estado' IS DISTINCT FROM 'disponible'
 THEN RAISE EXCEPTION 'Vista de compensación incorrecta: %',vista; END IF;
 pedido:=pedido||jsonb_build_object('revision',vista->'version','revisionConfirmada',true);
 aplicado:=public.banco_operar(mxn,'conciliar_apuntes_extracto',pedido);
 IF aplicado IS DISTINCT FROM public.banco_operar(mxn,'conciliar_apuntes_extracto',pedido)
   OR (aplicado#>>'{vinculos,0,importe}')::numeric IS DISTINCT FROM 0.01
   OR (aplicado#>>'{vinculos,0,pendiente}')::numeric IS DISTINCT FROM 0
   OR (SELECT count(*) FROM public.bbva_movimientos WHERE organization_id=empresa)<>1
   OR (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=ids[1])<>1
 THEN RAISE EXCEPTION 'La compensación fue duplicada o quedó pendiente: %',aplicado; END IF;
 -- Otra ocurrencia del extracto con referencia, monto y fecha idénticos.
 pedido:=comun||jsonb_build_object('statementId',doc_mxn,'naturaleza','Otro','linea',ids[2]);
 vista:=public.banco_operar(mxn,'previsualizar_apuntes_extracto',pedido);
 IF vista#>>'{partidas,0,movimiento}' IS NOT NULL THEN RAISE EXCEPTION 'Se eligió un apunte de otra ocurrencia'; END IF;
 PERFORM public.banco_operar(mxn,'conciliar_apuntes_extracto',pedido||jsonb_build_object('revision',vista->'version','revisionConfirmada',true));
 IF (SELECT count(DISTINCT movimiento_id) FROM public.banco_aplicaciones WHERE evidencia_id IN (ids[1],ids[2]))<>2
 THEN RAISE EXCEPTION 'Se confundieron ocurrencias distintas'; END IF;

 -- Con apunte compatible, MCP prepara y reutiliza después de aprobar en web.
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
 VALUES(aux,empresa,cuenta,fechas[3],refs[3],conceptos[3],montos[3],0,'manual-'||aux::text,actor);
 pedido:=comun||jsonb_build_object('accion','apuntes_extracto','cuenta',cuenta,'clave',gen_random_uuid(),
   'naturaleza','Otro','linea',ids[3]);
 BEGIN
   PERFORM public.mcp_servicio(lectura,'preparar',pedido);
   RAISE EXCEPTION 'Una conexión de lectura preparó un apunte';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 antes:=public.saldo_cuenta_bancaria(cuenta);
 propuesta:=public.mcp_servicio(huella,'preparar',pedido);
 IF propuesta#>>'{resumen,partidas,0,movimiento}' IS DISTINCT FROM aux::text
   OR propuesta::text LIKE '%privado%' OR propuesta::text LIKE '%PRIVADA%' OR propuesta::text LIKE '%bancario verificado%'
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id=ids[3])
 THEN RAISE EXCEPTION 'Propuesta MCP incompleta o publica información del extracto: %',propuesta; END IF;
 destino:=jsonb_build_object('cuenta',cuenta,'id',propuesta->'id','version',propuesta->'version','motivo','Cotejado con el banco');
 BEGIN
   PERFORM public.mcp_erp(empresa,'aprobar',destino);
   RAISE EXCEPTION 'El registro omitió la decisión humana';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 destino:=destino||'{"revisionConfirmada":true}';
 aplicado:=public.mcp_erp(empresa,'aprobar',destino);
 IF aplicado IS DISTINCT FROM public.mcp_erp(empresa,'aprobar',destino)
   OR aplicado#>>'{acuse,estado}' IS DISTINCT FROM 'registrada'
   OR aplicado#>>'{acuse,vinculos,0,movimiento}' IS DISTINCT FROM aux::text
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM antes
 THEN RAISE EXCEPTION 'Alta inesperada en reutilización: %',aplicado; END IF;

 -- Devolución y cargo se concilian en la misma decisión y con neto cero.
 pedido:=comun||jsonb_build_object('naturaleza','Reintegro','linea',ids[5],'contraparte',ids[4],'clave',gen_random_uuid(),
   'accion','apuntes_extracto','cuenta',cuenta);
 propuesta:=public.mcp_servicio(huella,'preparar',pedido);
 IF EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id IN (ids[4],ids[5]))
   OR (propuesta#>>'{resumen,neto}')::numeric IS DISTINCT FROM 0
   OR jsonb_array_length(propuesta#>'{resumen,partidas}') IS DISTINCT FROM 2
 THEN RAISE EXCEPTION 'La propuesta de devolución no conserva ambos lados: %',propuesta; END IF;
 BEGIN
   PERFORM public.mcp_servicio(huella,'preparar',pedido||jsonb_build_object('clave',gen_random_uuid(),
     'naturaleza','Otro','linea',ids[4],'contraparte',NULL));
   RAISE EXCEPTION 'Se permitió otra propuesta sobre el cargo antes de decidir';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
 destino:=jsonb_build_object('cuenta',cuenta,'id',propuesta->'id','version',propuesta->'version',
   'motivo','Devolución cotejada con el extracto','revisionConfirmada',true);
 aplicado:=public.mcp_erp(empresa,'aprobar',destino);
 IF jsonb_array_length(aplicado#>'{acuse,vinculos}') IS DISTINCT FROM 2
   OR (aplicado#>>'{acuse,neto}')::numeric IS DISTINCT FROM 0
   OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM antes
   OR NOT EXISTS(SELECT FROM public.bbva_movimientos b JOIN public.banco_aplicaciones a ON a.movimiento_id=b.id
     WHERE a.evidencia_id=ids[5] AND public._banco_reintegro_conciliado(b))
 THEN RAISE EXCEPTION 'Devolución parcialmente aplicada: %',aplicado; END IF;

 -- Una coincidencia ambigua exige decisión por identificadores. Una vista
 -- que perdió vigencia nunca crea otro apunte.
 FOR i IN 1..2 LOOP
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
   VALUES(empresa,cuenta,fechas[6],refs[6],conceptos[6],montos[6],0,gen_random_uuid()::text,actor);
 END LOOP;
 pedido:=comun||jsonb_build_object('naturaleza','Otro','linea',ids[6]);
 PERFORM pg_temp.apunte_error(cuenta,'previsualizar_apuntes_extracto',pedido,'MCP_AMBIGUA');
 pedido:=comun||jsonb_build_object('naturaleza','Otro','linea',ids[7]);
 vista:=public.banco_operar(cuenta,'previsualizar_apuntes_extracto',pedido);
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
 VALUES(empresa,cuenta,fechas[7],refs[7],conceptos[7],montos[7],0,gen_random_uuid()::text,actor);
 PERFORM pg_temp.apunte_error(cuenta,'conciliar_apuntes_extracto',
   pedido||jsonb_build_object('revision',vista->'version','revisionConfirmada',true),'MCP_REVISAR');

 IF (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=ANY(ids))<>5
   OR EXISTS(SELECT FROM public.banco_aplicaciones WHERE evidencia_id IN (ids[6],ids[7]))
   OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.organization_id=empresa
      AND num_nonnulls(b.pago_factura_id,b.pago_factura_lote_id,b.pago_proveedor_id,b.pago_proveedor_lote_id,
        b.anticipo_proveedor_id,b.traspaso_id)>0)
   OR EXISTS(SELECT FROM public.rep_agrupados WHERE organization_id=empresa)
 THEN RAISE EXCEPTION 'Se duplicaron enlaces o se afectó facturación'; END IF;
END $prueba$;

ROLLBACK;
