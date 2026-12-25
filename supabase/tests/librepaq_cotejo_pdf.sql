-- Control transaccional de Tesorería. No usa archivos del cliente ni conexiones externas.
BEGIN;
CREATE FUNCTION pg_temp.debe_rechazar(cuenta uuid,accion text,datos jsonb,esperado text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.banco_estado_pdf(cuenta,accion,datos);
 RAISE EXCEPTION 'No rechazó %',esperado;
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>esperado THEN RAISE; END IF;
END $$;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); colega uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid();
 id uuid; carga jsonb; leer jsonb; datos jsonb; cambio jsonb; vista jsonb; inicial jsonb; fuente jsonb; historial jsonb;
 prueba jsonb; firma jsonb; respuesta jsonb; marca text;
 informe jsonb:='{"campos":9,"impresas":2,"coinciden":2,"diferencias":0,"pendientes":0,"ambiguos":0,"sinTexto":0,"sinMovimientos":false}';
BEGIN
 IF has_function_privilege('authenticated','public.banco_estado_pdf_0230(uuid,text,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.banco_pdf_para_ia(uuid,uuid,uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.banco_pdf_para_ia(uuid,uuid,uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.banco_estado_pdf_0230(uuid,text,jsonb)','EXECUTE')
 OR has_function_privilege('authenticated','public.banco_pdf_sellar(uuid,uuid,uuid,uuid,text,jsonb,jsonb,boolean)','EXECUTE')
 OR has_function_privilege('anon','public.banco_pdf_sellar(uuid,uuid,uuid,uuid,text,jsonb,jsonb,boolean)','EXECUTE')
 OR NOT has_function_privilege('service_role','public.banco_pdf_sellar(uuid,uuid,uuid,uuid,text,jsonb,jsonb,boolean)','EXECUTE')
 OR has_table_privilege('authenticated','public.banco_pdf_decisiones','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('service_role','public.banco_pdf_fuentes','UPDATE,DELETE')
 THEN RAISE EXCEPTION 'Ruta de escritura o lectura no autorizada'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Laboratorio cotejo de originales');
 INSERT INTO auth.users(id,email,raw_user_meta_data)
 SELECT u,u||'@example.test','{"skip_auto_org":true}' FROM unnest(ARRAY[actor,colega]) u;
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero'),(empresa,colega,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero'),(colega,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial)
 VALUES(cuenta,empresa,'Ficticia','BBVA','77773210','USD',100,'2026-10-01');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
 VALUES(empresa,'AAA010101AAA','2026-01-01','paused',true,'prueba','temporal');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 carga:=public.banco_estado_pdf(cuenta,'recibir',jsonb_build_object('desde','2026-10-01','hasta','2026-10-31',
   'base64',encode(convert_to('%PDF-1.7 ficticio de laboratorio %%EOF','UTF8'),'base64')));
 id:=(carga->>'id')::uuid;
 leer:='{"status":"review","bank":"BBVA","accountLast4":"3210","currency":"USD","from":"2026-10-01","to":"2026-10-31",
 "opening":100,"closing":90,"credits":0,"debits":10,"creditCount":0,"debitCount":2,"pages":1,"readPages":[1]}'::jsonb
 ||jsonb_build_object('lines',(SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'date','2026-10-05',
  'reference','A123','description','Comisión','page',1,'amount',-5,'settlementDate','2026-10-06')) FROM generate_series(1,2)));
 datos:=jsonb_build_object('id',id,'version',1,'origen','ia','lectura',leer);
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos,'LC_PDF_FUENTE');
 BEGIN
  PERFORM public.banco_pdf_sellar(cuenta,id,actor,empresa,'sha256:'||repeat('0',64),leer,informe,false);
  RAISE EXCEPTION 'Se aceptó otro original';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_ORIGINAL' THEN RAISE; END IF; END;
 -- La IA debe quedar bloqueada tanto antes de enviar el original como al regresar del proveedor.
 IF public.banco_estado_pdf(cuenta,'extraer',datos) IS DISTINCT FROM public.banco_estado_pdf(cuenta,'descargar',datos)
 THEN RAISE EXCEPTION 'Se alteró el original'; END IF;
 FOREACH prueba IN ARRAY ARRAY['{"conciliacion":false}'::jsonb,'{"suspension":true}','{"remota":true}',
   '{"estado":"revoked"}','{"empresa":"otra"}','{"clave":"rotada"}','{"inicio":"2027-01-01"}'] LOOP
   IF prueba ?| ARRAY['empresa','inicio'] THEN
     -- Una vinculación existente impide cambiar el destino o recortar el periodo.
     BEGIN
       UPDATE public.lp_connections SET company=coalesce(prueba->>'empresa',company),
          cutoff=coalesce((prueba->>'inicio')::date,cutoff) WHERE org=empresa;
       RAISE EXCEPTION 'Permitió alterar la empresa o el periodo';
     EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_CUTOFF_MISMATCH' THEN RAISE; END IF; END;
     CONTINUE;
   END IF;
   UPDATE public.lp_connections SET conciliacion_2027=coalesce((prueba->>'conciliacion')::boolean,true),
      suspended=coalesce((prueba->>'suspension')::boolean,false),remote_suspended=coalesce((prueba->>'remota')::boolean,false),
      state=coalesce(prueba->>'estado','paused'),
      credential=coalesce(prueba->>'clave','temporal')
     WHERE org=empresa;
   marca:=CASE WHEN prueba ? 'clave' THEN 'LC_PDF_ORIGINAL' ELSE 'LC_BANCO_PERMISO' END;
   PERFORM pg_temp.debe_rechazar(cuenta,'extraer',datos,marca);
   BEGIN
    PERFORM public.banco_pdf_sellar(cuenta,id,actor,empresa,carga->>'support',leer,informe,true);
    RAISE EXCEPTION 'Se admitió una lectura fuera del piloto o con enlace distinto';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>marca THEN RAISE; END IF; END;
 END LOOP;
 UPDATE public.lp_connections SET credential='temporal' WHERE org=empresa;
 UPDATE public.organization_members SET role='vendedor' WHERE organization_id=empresa AND user_id=actor;
 PERFORM pg_temp.debe_rechazar(cuenta,'extraer',datos,'LC_BANCO_PERMISO');
 BEGIN
  PERFORM public.banco_pdf_sellar(cuenta,id,actor,empresa,carga->>'support',leer,informe,true);
  RAISE EXCEPTION 'Se aceptó a un usuario sin permisos financieros';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
 UPDATE public.organization_members SET role='tesorero' WHERE organization_id=empresa AND user_id=actor;
 IF EXISTS(SELECT FROM public.banco_pdf_fuentes WHERE estado_id=id)
 OR EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa)
 OR (SELECT state FROM public.lp_connections WHERE org=empresa) IS DISTINCT FROM 'paused'
 THEN RAISE EXCEPTION 'Alteró las fuentes o el estado del puente'; END IF;
 fuente:=public.banco_pdf_sellar(cuenta,id,actor,empresa,carga->>'support',leer,informe,true);
 IF fuente->>'modelReport'<>'model_reported' OR fuente->'lectura' IS DISTINCT FROM leer THEN RAISE EXCEPTION 'Origen'; END IF;
 cambio:=jsonb_set(leer,'{lines,0,date}','"2026-10-06"');
 IF public.banco_pdf_sellar(cuenta,id,colega,empresa,carga->>'support',cambio,informe,false) IS DISTINCT FROM fuente
 THEN RAISE EXCEPTION 'Reemplazó la primera lectura'; END IF;
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos||jsonb_build_object('lectura',cambio),'LC_PDF_FUENTE');
 PERFORM public.banco_estado_pdf(cuenta,'lectura',datos);
 PERFORM pg_temp.debe_rechazar(cuenta,'extraer',datos,'LC_PDF_ORIGINAL');
 datos:=jsonb_build_object('id',id,'version',2,'origen','manual','lectura',leer||'{"status":"verified"}');
 inicial:=public.banco_estado_pdf(cuenta,'cotejar',datos);
 IF inicial->>'resultado' IS DISTINCT FROM 'coincidencia' THEN RAISE EXCEPTION 'Falso positivo'; END IF;
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos,'LC_PDF_COTEJO');
 -- La misma suma y el mismo mes no validan un cambio de referencia ni de fecha.
 FOREACH prueba IN ARRAY ARRAY[cambio,jsonb_set(leer,'{lines,1,reference}','"B123"')] LOOP
   datos:=datos||jsonb_build_object('lectura',prueba||'{"status":"verified"}');
   vista:=public.banco_estado_pdf(cuenta,'cotejar',datos);
   IF vista->>'resultado' IS DISTINCT FROM 'correccion' OR vista->>'firma'=inicial->>'firma' THEN RAISE EXCEPTION 'No detectó cambio'; END IF;
   PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos||jsonb_build_object('decision',
     jsonb_build_object('confirmo',true,'firma',inicial->>'firma')),'LC_PDF_COTEJO');
 END LOOP;
 firma:=jsonb_build_object('firma',vista->>'firma','confirmo',true);
 FOREACH prueba IN ARRAY ARRAY[firma, firma||'{"acepto":"true","motivo":"Texto no booleano"}',
    firma||'{"acepto":true,"motivo":"   corto   "}',firma||'{"acepto":true,"motivo":"............."}',
    firma||jsonb_build_object('acepto',true,'motivo','Motivo'||chr(10)||'multilínea')] LOOP
   PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos||jsonb_build_object('decision',prueba),'LC_PDF_EXCEPCION');
 END LOOP;
 IF (SELECT version FROM public.banco_estados WHERE banco_estados.id=(carga->>'id')::uuid)<>2
 OR EXISTS (SELECT FROM public.banco_evidencias WHERE cuenta_id=cuenta)
 OR jsonb_array_length(public.banco_estado_pdf(cuenta,'historial',datos))<>1 THEN RAISE EXCEPTION 'Escritura parcial'; END IF;
 firma:=firma||'{"acepto":true,"motivo":"Referencia confirmada en página 1"}';
 datos:=datos||jsonb_build_object('decision',firma);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',colega,'role','authenticated')::text,true);
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos,'LC_PDF_COTEJO');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 respuesta:=public.banco_estado_pdf(cuenta,'lectura',datos);
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos,'LC_PDF_VERSION');
 PERFORM pg_temp.debe_rechazar(cuenta,'lectura',datos||'{"version":3}','LC_PDF_COTEJO');
 historial:=public.banco_estado_pdf(cuenta,'historial',datos);
 marca:=encode(sha256(convert_to((respuesta->'lectura')::text,'UTF8')),'hex');
 IF jsonb_array_length(historial)<>2 OR historial#>>'{0,autor}' IS DISTINCT FROM actor::text OR
   historial#>>'{0,motivo}' IS DISTINCT FROM firma->>'motivo' OR historial#>>'{0,evaluacion,lectura}' IS DISTINCT FROM marca OR
   historial#>>'{0,evaluacion,soporte}' IS DISTINCT FROM carga->>'support' OR
   historial#>>'{0,evaluacion,inicial}' IS DISTINCT FROM historial#>>'{1,evaluacion,lectura}' OR
   (historial#>'{0,excepcion}') IS DISTINCT FROM 'true'::jsonb OR (historial#>'{1,confirmada}') IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'Registro inconsistente'; END IF;
 UPDATE public.organization_members SET role='vendedor' WHERE organization_id=empresa AND user_id=actor;
 PERFORM pg_temp.debe_rechazar(cuenta,'historial',datos,'LC_BANCO_PERMISO');
 PERFORM pg_temp.debe_rechazar(cuenta,'cotejar',datos,'LC_BANCO_PERMISO');
END $prueba$;
ROLLBACK;
