BEGIN;
SET LOCAL ROLE postgres;
DO $test$
DECLARE
 v_empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 hoy date:=DATE '2026-06-21'; dia date:=DATE '2026-08-10'; mov uuid:=gen_random_uuid();
 cuenta uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); estado_pdf uuid:=gen_random_uuid();
 pedido jsonb; vista jsonb; confirmacion jsonb; respuesta jsonb; saldo numeric;
 llave text:=encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex');
BEGIN
 INSERT INTO public.organizations(id,nombre) VALUES(v_empresa,'Elogistix');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,'ag19-contador@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(v_empresa,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email,rfc) VALUES(cliente,v_empresa,'Cliente QA','ag19@example.test','BBB010101BBB');
 INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(v_empresa,'empresa','rfc','"AAA010101AAA"')
   ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=excluded.valor;
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(v_empresa,'AAA010101AAA',hoy-20,'paused',true,false,false,'prueba','clave-sintetica');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,numero_cuenta,saldo_inicial,fecha_saldo_inicial,activa)
   VALUES(cuenta,v_empresa,'QA agosto','BBVA','USD','0000005614',3767.14,DATE '2026-08-01',true);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta,'qa-ag19','ABC','prueba.pdf',actor);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(estado_pdf,v_empresa,cuenta,'qa-ag19','USD',DATE '2026-08-01',DATE '2026-08-31','prueba','AAA010101AAA',
      sha256(convert_to('clave-sintetica','UTF8')),3,3);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
   VALUES(linea,v_empresa,cuenta,'USD',dia,'QA-937-939-940','Abono sintético',17472,'prueba.pdf','mov-qa',1,actor,'qa-ag19');
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(estado_pdf,3,'manual','verified',jsonb_build_object('opening',3767.14,'closing',21239.14,'credits',17472,
     'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
     'id',linea,'date',dia,'amount',17472))),actor,now());

 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
 VALUES(v_empresa,actor,public._mcp_perfil(v_empresa,actor),llave,true,now()+interval '1 hour');
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,concepto,referencia,abono,cargo,hash_dedupe,importado_por)
 VALUES(mov,v_empresa,cuenta,dia,'Abono de tercero de prueba','01',17472,0,mov::text,actor);
 UPDATE public.bbva_movimientos SET estado_conciliacion='Ignorado',motivo_ignorar='Aclaración manual anterior'
 WHERE id=mov;
 saldo:=public.saldo_cuenta_bancaria(cuenta);
 pedido:=jsonb_build_object('cuenta',cuenta,'statementId',estado_pdf,'version',3,'linea',linea,
   'movimiento',mov,'clave',gen_random_uuid(),'motivo','Aviso del ordenante cotejado en el laboratorio');
 IF saldo<>21239.14 THEN RAISE EXCEPTION 'El ignorado ya debe estar incluido en el auxiliar'; END IF;
 BEGIN
  PERFORM public.ag19_preparar_web(v_empresa,actor,pedido-'movimiento','{}');
  RAISE EXCEPTION 'Se ofreció un alta duplicada';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'AG19_MOVIMIENTO' THEN RAISE; END IF; END;
 vista:=public.mcp_servicio(llave,'ag19_preparar',jsonb_build_object('pedido',pedido,'originales','{}'::jsonb));
 IF (vista->>'efecto')::numeric IS DISTINCT FROM 0 OR vista->>'modo' IS DISTINCT FROM 'ignorado'
   OR vista ?| ARRAY['motivo','referencia','motivoIgnorar','conceptoIgnorado','referenciaMovimiento']
 THEN RAISE EXCEPTION 'Resumen de revisión incorrecto'; END IF;
 confirmacion:=jsonb_build_object('id',vista->>'id','revision',vista->>'revision','ordenante',true,
   'archivo',encode(convert_to('%PDF-1.7 Comprobante de pago de prueba %%EOF','UTF8'),'base64'));
 BEGIN
  PERFORM public.ag19_erp('confirmar',confirmacion-'archivo');
  RAISE EXCEPTION 'Aceptó un depósito sin aviso';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'AG19_AVISO' THEN RAISE; END IF; END;
 BEGIN
  UPDATE public.bbva_movimientos SET referencia='diferente' WHERE id=mov;
  PERFORM public.ag19_erp('confirmar',confirmacion);
  RAISE EXCEPTION 'Aplicó un apunte modificado';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'AG19_CAMBIO' THEN RAISE; END IF; END;
 IF (SELECT estado_conciliacion FROM public.bbva_movimientos WHERE id=mov)<>'Ignorado' THEN RAISE EXCEPTION 'Se reactivó sin autorización'; END IF;
 INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,abono,cargo,hash_dedupe,importado_por)
 VALUES(v_empresa,cuenta,DATE '2026-09-04','Fuera del corte','02',321,0,gen_random_uuid()::text,actor);
 respuesta:=public.ag19_erp('confirmar',confirmacion);
 IF respuesta#>>'{acuse,movimiento}' IS DISTINCT FROM mov::text OR respuesta#>>'{acuse,aplicacion}' IS NULL
    OR public.ag19_erp('confirmar',confirmacion) IS DISTINCT FROM respuesta
    OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo+321
    OR (respuesta->>'saldo')::numeric IS DISTINCT FROM saldo
    OR respuesta->>'conceptoIgnorado' IS DISTINCT FROM 'Abono de tercero de prueba'
    OR respuesta->>'motivoIgnorar' IS DISTINCT FROM 'Aclaración manual anterior'
    OR (SELECT count(*) FROM public.bbva_movimientos WHERE cuenta_bancaria_id=cuenta AND fecha<'2026-09-01')<>1
    OR (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=linea)<>1
    OR public.ag19_erp('descargar',confirmacion) IS DISTINCT FROM confirmacion->'archivo'
    OR jsonb_array_length(public.ag19_erp('consultar',pedido))<>1
 THEN RAISE EXCEPTION 'El vínculo se duplicó o alteró el saldo'; END IF;
 BEGIN
   PERFORM public.banco_operar(cuenta,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',
     jsonb_build_array(jsonb_build_object('vinculo',respuesta#>>'{acuse,aplicacion}','motivo','Prueba de reverso parcial'))));
   RAISE EXCEPTION 'Se revirtió sólo el vínculo';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'AG19_REVISAR' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.bbva_movimientos SET deleted_at=now() WHERE id=mov;
   RAISE EXCEPTION 'Se borró el apunte del acuse';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'AG19_REVISAR' THEN RAISE; END IF; END;
END $test$;
ROLLBACK;
