-- Recorrido completo sobre documentos sintéticos. Las solicitudes y sus efectos
-- se destruyen con la transacción. El proceso nunca llama a un banco o al SAT.
BEGIN;
SET LOCAL ROLE postgres;
CREATE FUNCTION pg_temp.fx_doc(empresa uuid,actor uuid,cuenta uuid,divisa text,dia date,valor numeric,ref text)
RETURNS uuid LANGUAGE plpgsql AS $doc$
DECLARE linea uuid:=gen_random_uuid(); doc uuid:=gen_random_uuid();
 concepto text:=CASE WHEN valor<0 THEN 'E62' ELSE 'E57' END||' TRASPASO ENTRE CUENTAS';
BEGIN
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'BBVA prueba '||divisa,'BBVA',divisa::public.moneda,0,dia-5);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,linea::text,convert_to('Sintético','UTF8'),'laboratorio.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
   archivo,huella,ocurrencia,autor,origen)
 VALUES(linea,empresa,cuenta,divisa,dia,ref,concepto,valor,1000000+valor,'laboratorio.pdf',linea::text,1,actor,linea::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
 VALUES(doc,empresa,cuenta,linea::text,divisa,dia,dia,'ensayo','AAA010101AAA',sha256(convert_to(doc::text,'UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
 VALUES(doc,1,'manual','verified',jsonb_build_object('opening',1000000,'closing',1000000+valor,
   'credits',greatest(0,valor),'debits',greatest(0,-valor),'creditCount',(valor>0)::int,'debitCount',(valor<0)::int,
   'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',valor,
   'description',concepto,'reference',ref))),actor,now());
 RETURN linea;
END $doc$;

CREATE FUNCTION pg_temp.fx_ensayo(usd numeric,mxn numeric,control integer DEFAULT NULL)
RETURNS void LANGUAGE plpgsql AS $ensayo$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); m uuid:=gen_random_uuid();
 a uuid; b uuid; dia date:=public.fecha_negocio_mx()-40; referencia text:='912345.0177.01';
 huella text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
 base jsonb; op jsonb; par jsonb; vista jsonb; propuesta jsonb; respuesta jsonb; destino jsonb; datos jsonb;
 clave uuid:=gen_random_uuid(); tr_id uuid; otra jsonb;
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Ensayo FX '||empresa);
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
 VALUES(empresa,'AAA010101AAA',dia-6,'paused',true,'prueba','ensayo',false,false);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 VALUES(empresa,actor,public._mcp_perfil(empresa,actor),huella,true,now()+interval '1 hour');
 a:=pg_temp.fx_doc(empresa,actor,u,'USD',dia,usd,referencia);
 b:=pg_temp.fx_doc(empresa,actor,m,'MXN',dia,mxn,referencia);
 IF control IS NOT NULL THEN
   UPDATE public.cuentas_bancarias SET saldo_inicial=50000 WHERE id=u;
   tr_id:=public.registrar_traspaso_bancario(u,m,dia+control,-usd,mxn/(-usd),0,'Divisas de control','',gen_random_uuid());
 END IF;
 base:=jsonb_build_object('vista','traspasos','cuenta',u,'inicio',dia,'fin',dia);
 par:=public.mcp_servicio(huella,'consultar',base);
 IF jsonb_array_length(par->'pares') IS DISTINCT FROM 1 OR par::text LIKE '%'||referencia||'%' OR par->>'truncado'<>'false'
   THEN RAISE EXCEPTION 'Listado incompleto o con referencia expuesta %',par; END IF;
 IF control IS NOT NULL THEN
   IF par#>>'{pares,0,estado}' IS DISTINCT FROM 'existente' OR (par#>>'{pares,0,traspaso}')::uuid IS DISTINCT FROM tr_id
   THEN RAISE EXCEPTION 'El control % ya estaba registrado %',control,par; END IF;
   RETURN;
 END IF;
 IF par#>>'{pares,0,estado}' IS DISTINCT FROM 'disponible' OR par#>>'{pares,0,referenciaCoincide}' IS DISTINCT FROM 'true'
 THEN RAISE EXCEPTION 'Falta par %',par; END IF;
 op:=jsonb_build_object('cuenta',u,'linea',a,'contraparte',b);
 otra:=jsonb_build_object('cuenta',m,'linea',b,'contraparte',a);
 vista:=public.mcp_servicio(huella,'consultar',op||'{"vista":"vista_traspaso"}');
 IF (vista->>'tipoCambio')::numeric IS DISTINCT FROM round(abs(mxn/usd),8) OR vista ? 'referencia'
 THEN RAISE EXCEPTION 'Paridad o referencia'; END IF;
 datos:=op||jsonb_build_object('accion','traspaso_historico','motivo','Dos estados bancarios de prueba cotejados',
   'revision',vista->>'version','clave',clave);
 propuesta:=public.mcp_servicio(huella,'preparar',datos);
 IF propuesta->>'estado' IS DISTINCT FROM 'pendiente' OR propuesta::text LIKE '%'||referencia||'%'
   OR propuesta IS DISTINCT FROM public.mcp_servicio(huella,'preparar',datos)
   OR EXISTS(SELECT FROM public.traspasos_bancarios WHERE organization_id=empresa)
 THEN RAISE EXCEPTION 'Propuesta no idempotente o aplicada antes de aprobación'; END IF;
 destino:=jsonb_build_object('id',propuesta->'id','version',propuesta->'version');
 IF usd=-57996.56 THEN
   BEGIN
     PERFORM public.mcp_servicio(huella,'preparar',datos||otra||jsonb_build_object('clave',gen_random_uuid()));
     RAISE EXCEPTION 'Se admitió reservar el otro extremo';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.mcp_erp(empresa,'aprobar',destino||jsonb_build_object('cuenta',u,'motivo','Intento por vía genérica.'));
     RAISE EXCEPTION 'Se admitió la vía genérica';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   respuesta:=public.fx_traspaso('rechazar',destino);
   IF respuesta->>'estado' IS DISTINCT FROM 'rechazada' OR respuesta IS DISTINCT FROM public.fx_traspaso('rechazar',destino)
   THEN RAISE EXCEPTION 'Rechazo incorrecto'; END IF;
   datos:=datos||jsonb_build_object('clave',gen_random_uuid());
   propuesta:=public.mcp_servicio(huella,'preparar',datos);
   destino:=jsonb_build_object('id',propuesta->'id','version',propuesta->'version');
   UPDATE public.mcp_solicitudes SET vence=clock_timestamp()-interval '1 second' WHERE id=(destino->>'id')::uuid;
   BEGIN
     PERFORM public.fx_traspaso('aprobar',destino);
     RAISE EXCEPTION 'Se aplicó solicitud vencida';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
   datos:=datos||jsonb_build_object('clave',gen_random_uuid());
   propuesta:=public.mcp_servicio(huella,'preparar',datos);
   destino:=jsonb_build_object('id',propuesta->'id','version',propuesta->'version');
 END IF;
 respuesta:=public.fx_traspaso('propuesta',destino);
 IF respuesta->>'estado' IS DISTINCT FROM 'pendiente' OR respuesta#>>'{resumen,referencia}' IS DISTINCT FROM referencia
 THEN RAISE EXCEPTION 'Falta revisión ERP %',respuesta; END IF;
 respuesta:=public.fx_traspaso('aprobar',destino);
 IF respuesta->>'estado' IS DISTINCT FROM 'registrado' OR respuesta IS DISTINCT FROM public.fx_traspaso('aprobar',destino)
 THEN RAISE EXCEPTION 'Falta registro idempotente'; END IF;
 tr_id:=(respuesta->>'traspaso')::uuid;
 IF public.saldo_cuenta_bancaria(u) IS DISTINCT FROM usd OR public.saldo_cuenta_bancaria(m) IS DISTINCT FROM mxn
   OR (SELECT count(*) FROM public.bbva_movimientos x WHERE x.traspaso_id=tr_id AND x.deleted_at IS NULL)<>2
   OR (SELECT count(*) FROM public.banco_aplicaciones x WHERE x.evidencia_id IN (a,b) AND x.reverso IS NULL)<>2
 THEN RAISE EXCEPTION 'Los dos auxiliares no coinciden con el banco'; END IF;
 respuesta:=public.mcp_servicio(huella,'estado',jsonb_build_object('id',destino->'id'));
 IF respuesta->>'estado' IS DISTINCT FROM 'registrada' OR respuesta::text LIKE '%'||referencia||'%'
    OR respuesta#>>'{acuse,resultado,traspaso}' IS DISTINCT FROM tr_id::text THEN RAISE EXCEPTION 'Acuse %',respuesta; END IF;
 respuesta:=public.mcp_servicio(huella,'consultar',jsonb_build_object('vista','detalle_traspaso','traspaso',tr_id));
 IF (respuesta#>>'{origen,pendiente}')::numeric IS DISTINCT FROM 0 OR (respuesta#>>'{destino,pendiente}')::numeric IS DISTINCT FROM 0
   OR respuesta ? 'referencia' THEN RAISE EXCEPTION 'Detalle incorrecto'; END IF;
 respuesta:=public.fx_traspaso('revertir',jsonb_build_object('traspaso',tr_id,'revision',respuesta->>'version',
   'motivo','Ensayo de reversión conjunta verificado'));
 IF respuesta->>'estado' IS DISTINCT FROM 'revertido' OR public.saldo_cuenta_bancaria(u) IS DISTINCT FROM 0
   OR public.saldo_cuenta_bancaria(m) IS DISTINCT FROM 0 THEN RAISE EXCEPTION 'Reversión incompleta'; END IF;
END $ensayo$;
-- Una compra, catorce ventas y dos traspasos de control con fecha coincidente y desplazada.
SELECT pg_temp.fx_ensayo(usd,mxn) FROM (VALUES
 (27380,-485023.01),(-10000,161111),(-6000,96589.80),(-5000,86341),(-57996.56,1000000),
 (-5807.30,100000),(-7442.09,130000),(-4487.20,80000),(-2000,35701.60),(-11561.78,208000),
 (-3937.61,70760),(-3834.04,68320),(-1909.03,34320),(-22621.62,400000),(-10000,176619)
) f(usd,mxn);
SELECT pg_temp.fx_ensayo(-1500,24182.55,1),pg_temp.fx_ensayo(-4000,74742,0);
ROLLBACK;
