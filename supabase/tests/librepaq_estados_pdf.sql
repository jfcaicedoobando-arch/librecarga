BEGIN;
DO $test$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cuenta uuid:=gen_random_uuid(); id_doc uuid;
 carga jsonb:=jsonb_build_object('desde','2026-10-01','hasta','2026-10-31',
  'base64',encode(convert_to('%PDF-1.7 test only %%EOF','UTF8'),'base64'));
 registro jsonb; tarea jsonb; original jsonb; info jsonb; cambio jsonb; r jsonb; v int; reserva uuid;
 retiro jsonb; retirado uuid; noviembre jsonb;
 informe jsonb:='{"campos":0,"impresas":0,"coinciden":0,"diferencias":0,"pendientes":0,"ambiguos":0,"sinTexto":2,"sinMovimientos":false}';
BEGIN
 IF has_function_privilege('anon','public.banco_estado_pdf(uuid,text,jsonb)','execute')
 OR has_function_privilege('authenticated','public.lp_bank_next(uuid)','execute')
 OR has_function_privilege('authenticated','public.lp_bank_ack(uuid,uuid,int,timestamptz,text)','execute')
 OR has_table_privilege('authenticated','public.banco_versiones','select')
 OR has_table_privilege('service_role','public.banco_estados','update') THEN RAISE EXCEPTION 'Permisos amplios'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Pruebas de estados');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,numero_cuenta,moneda,saldo_inicial,fecha_saldo_inicial)
  VALUES(cuenta,empresa,'Prueba','BBVA','0000123456','USD',150000,'2026-10-01');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 BEGIN
  PERFORM public.banco_estado_pdf(cuenta,'recibir',carga);
  RAISE EXCEPTION 'Falta piloto';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential)
 VALUES(empresa,'AAA010101AAA','2026-01-01','paused',true,'prueba','temporal');
 registro:=public.banco_estado_pdf(cuenta,'recibir',carga);
 id_doc:=(registro->>'id')::uuid;
 original:=jsonb_build_object('id',id_doc);
 IF registro->>'status' IS DISTINCT FROM 'received' OR public.banco_estado_pdf(cuenta,'recibir',carga)<>registro
 OR public.banco_estado_pdf(cuenta,'descargar',original)->>'base64' IS DISTINCT FROM carga->>'base64'
 OR public.banco_estado_pdf(cuenta,'listar',carga)->0 IS DISTINCT FROM registro
 THEN RAISE EXCEPTION 'Original o idempotencia'; END IF;
 BEGIN
  PERFORM public.banco_estado_pdf(cuenta,'recibir',carga||jsonb_build_object('base64',encode(convert_to('%PDF-1.7 otro %%EOF','UTF8'),'base64')));
  RAISE EXCEPTION 'Solape';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_DUPLICADO' THEN RAISE; END IF; END;
 UPDATE public.lp_connections SET suspended=true WHERE org=empresa;
 IF public.lp_bank_next(id_doc) IS NOT NULL THEN RAISE EXCEPTION 'Suspendido'; END IF;
 BEGIN
  UPDATE public.lp_connections SET company='otra' WHERE org=empresa;
  RAISE EXCEPTION 'Desviado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_CUTOFF_MISMATCH' THEN RAISE; END IF; END;
 UPDATE public.lp_connections SET suspended=false,credential='nueva' WHERE org=empresa;
 IF public.lp_bank_next(id_doc) IS NOT NULL THEN RAISE EXCEPTION 'Revinculado'; END IF;
 UPDATE public.lp_connections SET credential='temporal' WHERE org=empresa;
 tarea:=public.lp_bank_next(id_doc);
 IF tarea->>'file' IS DISTINCT FROM carga->>'base64' OR public.lp_bank_next(id_doc) IS NOT NULL
 OR public.lp_bank_ack(id_doc,gen_random_uuid(),1,now(),NULL)
 THEN RAISE EXCEPTION 'Reserva o acuse'; END IF;
 UPDATE public.banco_estados SET disponible=now()-interval '1 min' WHERE id=id_doc;
 reserva:=(public.lp_bank_next(id_doc)->>'lease')::uuid;
 IF reserva IS NULL OR public.lp_bank_ack(id_doc,(tarea->>'lease')::uuid,1,now(),NULL)
 OR NOT public.lp_bank_ack(id_doc,reserva,1,now(),NULL) THEN RAISE EXCEPTION 'Respuesta tardía'; END IF;
 info:='{"status":"review","bank":"BBVA","accountLast4":"3456","currency":"USD","from":"2026-10-01","to":"2026-10-31",
 "opening":100,"closing":100,"credits":10,"debits":10,"creditCount":1,"debitCount":2,"pages":2,"readPages":[1,2],"lines":[]}';
 cambio:=original||jsonb_build_object('version',1,'lectura',info,'origen','ia');
 PERFORM public.banco_pdf_sellar(cuenta,id_doc,actor,empresa,registro->>'support',info,informe,false);
 registro:=public.banco_estado_pdf(cuenta,'lectura',cambio);
 IF registro->>'version'<>'2' OR EXISTS(SELECT FROM public.banco_evidencias WHERE cuenta_id=cuenta) THEN RAISE EXCEPTION 'Lectura automática'; END IF;
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',cambio);
   RAISE EXCEPTION 'Versión obsoleta';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_VERSION' THEN RAISE; END IF; END;
 cambio:=original||'{"version":2,"origen":"manual"}';
 info:=info||'{"status":"verified"}';
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',cambio||jsonb_build_object('lectura',info));
   RAISE EXCEPTION 'Omisiones compensadas';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_LECTURA' THEN RAISE; END IF; END;
 info:=info||jsonb_build_object('lines',(SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'amount',x,
   'reference','F1','description','Banco','page',1,'date','2026-10-05')) FROM unnest(ARRAY[-5,-5,10]) x));
 FOREACH r IN ARRAY ARRAY['{"readPages":[1]}'::jsonb,'{"pages":1,"readPages":[1]}','{"accountLast4":"9988"}','{"debitCount":1}','{"currency":"MXN"}'] LOOP
  BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',cambio||jsonb_build_object('lectura',info||r));
   RAISE EXCEPTION 'Faltó control %',r;
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_LECTURA' THEN RAISE; END IF; END;
 END LOOP;
 cambio:=cambio||jsonb_build_object('lectura',info);
 r:=public.banco_estado_pdf(cuenta,'cotejar',cambio);
 registro:=public.banco_estado_pdf(cuenta,'lectura',cambio||jsonb_build_object('decision',jsonb_build_object(
   'firma',r->>'firma','confirmo',true,'acepto',true,'motivo','Verifiqué las tres filas en ambas páginas')));
 IF registro->>'version' IS DISTINCT FROM '3' OR registro->>'pagesDetected' IS DISTINCT FROM '2'
 OR (SELECT count(*) FROM public.banco_evidencias WHERE cuenta_id=cuenta)<>3
 OR (SELECT max(ocurrencia) FROM public.banco_evidencias WHERE cuenta_id=cuenta)<>2
 OR EXISTS(SELECT FROM public.bbva_movimientos WHERE cuenta_bancaria_id=cuenta)
 OR EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa)
 THEN RAISE EXCEPTION 'Evidencias o efecto contable'; END IF;
 FOR v IN 2..3 LOOP
  tarea:=public.lp_bank_next(id_doc);
  IF (tarea#>>'{statement,version}')::int IS DISTINCT FROM v OR tarea->>'file' IS NOT NULL
   OR NOT public.lp_bank_ack(id_doc,(tarea->>'lease')::uuid,v,now(),NULL)
   THEN RAISE EXCEPTION 'Acuse %',v; END IF;
 END LOOP;
 IF public.lp_bank_next(id_doc) IS NOT NULL OR public.banco_estado_pdf(cuenta,'detalle',original)->>'deliveredVersion'<>'3'
  THEN RAISE EXCEPTION 'Reenvío'; END IF;
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'retirar',original||'{"version":3,"motivo":"Ya comprobado"}');
   RAISE EXCEPTION 'Retiró una lectura comprobada';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_VERSION' THEN RAISE; END IF; END;
 noviembre:=jsonb_build_object('desde','2026-11-01','hasta','2026-11-30',
   'base64',encode(convert_to('%PDF-1.7 nov example %%EOF','UTF8'),'base64'));
 retirado:=(public.banco_estado_pdf(cuenta,'recibir',noviembre)->>'id')::uuid;
 reserva:=(public.lp_bank_next(retirado)->>'lease')::uuid;
 retiro:=jsonb_build_object('id',retirado,'version',1,'motivo','Periodo equivocado');
 PERFORM public.banco_pdf_sellar(cuenta,retirado,actor,empresa,public.banco_estado_pdf(cuenta,'detalle',retiro)->>'support',
   info||'{"status":"review"}',informe||'{"pendientes":3}',false);
 PERFORM public.banco_estado_pdf(cuenta,'lectura',retiro||jsonb_build_object('lectura',info||'{"status":"review"}','origen','ia'));
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'retirar',retiro);
   RAISE EXCEPTION 'Retiro obsoleto';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_VERSION' THEN RAISE; END IF; END;
 retiro:=retiro||'{"version":2}';
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'retirar',retiro||'{"motivo":"   "}');
   RAISE EXCEPTION 'Retiro sin motivo';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_MOTIVO' THEN RAISE; END IF; END;
 registro:=public.banco_estado_pdf(cuenta,'retirar',retiro);
 IF registro->>'status' IS DISTINCT FROM 'withdrawn' OR registro->>'withdrawalReason' IS DISTINCT FROM 'Periodo equivocado'
 OR registro IS DISTINCT FROM public.banco_estado_pdf(cuenta,'retirar',retiro)
 OR public.banco_estado_pdf(cuenta,'descargar',retiro)->>'base64' IS DISTINCT FROM noviembre->>'base64'
 OR public.lp_bank_ack(retirado,reserva,1,now(),NULL)
 THEN RAISE EXCEPTION 'Conservación, idempotencia o acuse tardío de retiro'; END IF;
 tarea:=public.lp_bank_next(retirado);
 IF tarea->>'file' IS NOT NULL OR tarea#>>'{statement,status}' IS DISTINCT FROM 'withdrawn'
 OR tarea#>>'{statement,version}' IS DISTINCT FROM '3' OR tarea#>'{statement,lines}' IS DISTINCT FROM '[]'::jsonb
 OR tarea::text LIKE '%equivocado%' OR public.lp_bank_ack(retirado,(tarea->>'lease')::uuid,1,now(),NULL)
 OR NOT public.lp_bank_ack(retirado,(tarea->>'lease')::uuid,3,now(),NULL)
 OR public.lp_bank_next(retirado) IS NOT NULL THEN RAISE EXCEPTION 'Entrega de retiro sin PDF'; END IF;
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'lectura',retiro||jsonb_build_object('version',3,'lectura',info,'origen','manual'));
   RAISE EXCEPTION 'Reapertura de un retiro';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PDF_VERSION' THEN RAISE; END IF; END;
 registro:=public.banco_estado_pdf(cuenta,'recibir',noviembre||'{"desde":"2026-11-02"}');
 IF registro->>'id' IS NOT DISTINCT FROM retirado::text OR registro->>'status' IS DISTINCT FROM 'received'
 OR jsonb_array_length(public.banco_estado_pdf(cuenta,'listar',noviembre))<>2
 OR EXISTS(SELECT FROM public.lp_outbox WHERE org=empresa)
 OR (SELECT count(*) FROM public.banco_evidencias WHERE cuenta_id=cuenta)<>3
 THEN RAISE EXCEPTION 'Alta corregida sin duplicar ni afectar contabilidad'; END IF;
 DELETE FROM public.organization_members WHERE user_id=actor AND organization_id=empresa;
 BEGIN
   PERFORM public.banco_estado_pdf(cuenta,'descargar',original);
   RAISE EXCEPTION 'Acceso retirado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_BANCO_PERMISO' THEN RAISE; END IF; END;
END $test$;
SET CONSTRAINTS ALL IMMEDIATE;
ROLLBACK;
