-- La bitácora fiscal cambia el documento del mismo cobro. Las cuentas, el
-- dinero y los envíos permanecen intactos. Datos inventados y transacción local.
BEGIN;
DO $test$
DECLARE
 o uuid:=gen_random_uuid(); actor_ uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 f uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); ct uuid:=gen_random_uuid();
 original_ uuid:=gen_random_uuid(); nuevo uuid:=gen_random_uuid(); dia date:=public.fecha_negocio_mx()-1;
 pago_ uuid; mov uuid; ev uuid:=gen_random_uuid(); p public.pagos_factura;
 k text; args jsonb; d jsonb; fiscal_ jsonb; solicitud jsonb; propuesta uuid; intento uuid;
 version_ text:=repeat('a',64); xml_ text:=o||'/rep/'||original_||'.xml';
 actual jsonb; banco jsonb; cola jsonb; id_aplicacion uuid; otra_fecha uuid:=gen_random_uuid();
 otra_cuenta uuid:=gen_random_uuid(); consulta jsonb; por_original jsonb; paridad jsonb;
BEGIN
 IF has_function_privilege('authenticated','public._sustitucion_rep_folio()','EXECUTE')
   OR has_function_privilege('anon','public._mcp_documentos(uuid,jsonb)','EXECUTE')
   OR has_function_privilege('authenticated','public._mcp_documentos(uuid,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','public._mcp_documentos(uuid,jsonb)','EXECUTE')
   THEN RAISE EXCEPTION 'La búsqueda fiscal solo se accede desde MCP'; END IF;
 IF has_function_privilege('authenticated','public.rep_fuente_fiscal(uuid,uuid,uuid)','EXECUTE')
   OR has_function_privilege('anon','public.rep_fuente_fiscal(uuid,uuid,uuid)','EXECUTE')
   OR has_function_privilege('service_role','public._mcp_rep_fuente_v2(uuid,uuid,uuid)','EXECUTE')
   OR has_function_privilege('authenticated','public._sustitucion_rep_fiscal()','EXECUTE')
   THEN RAISE EXCEPTION 'ACL de revisión fiscal'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(o,'Organización fiscal de prueba');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor_,'rep-v2@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(o,actor_,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor_,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,o,'Pruebas','rep-v2@example.test');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
 VALUES(o,'AAA010101AAA',dia-30,'paused',true,'empresa','simulada',false,false);
 INSERT INTO public.facturapi_credenciales(organization_id,facturapi_org_id) VALUES(o,'org-qa')
  ON CONFLICT(organization_id) DO UPDATE SET facturapi_org_id='org-qa';
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
 VALUES(ct,o,'Cobros USD','Banco de prueba','USD',0,dia-60,true),
       (otra_cuenta,o,'Segunda cuenta USD','Banco de prueba','USD',0,dia-60,true);
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(dia-1,16,dia-2)
  ON CONFLICT(fecha) DO UPDATE SET usd_mxn=16,fecha_publicacion_usd=dia-2;
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
   metodo_pago,fecha_emision,fecha_vencimiento,estado,tipo_cambio,ambiente)
 VALUES(f,o,cliente,'Pruebas','QA-REP-USD',100,0,100,'USD','PPD',dia-1,dia+30,'Borrador',16,'sandbox');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
 VALUES(f,o,'Flete',1,100,100,'USD');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=u,factura_xml_backup_path=o||'/emitidas/'||u||'.xml'
  WHERE id=f;
 INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,fecha_publicacion_usd) VALUES(dia,17,dia-1)
  ON CONFLICT(fecha) DO UPDATE SET usd_mxn=17,fecha_publicacion_usd=dia-1;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor_,'role','authenticated')::text,true);
 SET LOCAL ROLE authenticated;
 pago_:=(public.registrar_pago_factura_atomico(f,dia,100,'USD',16,100,'03','QA-REMESA','',0,ct,gen_random_uuid())->>'pago_id')::uuid;
 k:=encode(sha256(convert_to(public.mcp_erp(o,'crear','{"preparar":true}')->>'token','UTF8')),'hex');
 RESET ROLE;
 UPDATE public.pagos_factura SET estado_rep='Timbrado',uuid_rep=original_,ambiente='sandbox',
   rep_xml_backup_path=xml_,facturapi_rep_id='rep-original',serie_rep='P',folio_rep=21 WHERE id=pago_ RETURNING * INTO STRICT p;
 SELECT id INTO STRICT mov FROM public.bbva_movimientos WHERE pago_factura_id=pago_;
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(ct,'qa-rep','test','test.csv',actor_);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
  saldo,archivo,huella,ocurrencia,autor,origen)
 VALUES(ev,o,ct,'USD',dia,'QA-REMESA','Cobro',100,100,'test.csv','test',1,actor_,'qa-rep');
 args:=jsonb_build_object('vista','rep_fuente','v2',true,'cuenta',ct,'original',original_);
 SET LOCAL ROLE service_role;
 d:=public.mcp_servicio(k,'consultar',args);
 IF d IS DISTINCT FROM public.rep_fuente_fiscal(o,pago_,original_) OR d->>'conciliado'<>'false'
   OR d->>'versionBanco' !~ '^[0-9a-f]{64}$' OR d#>>'{dof,usd_mxn}' IS NULL
   THEN RAISE EXCEPTION 'El diagnóstico debe funcionar antes de aplicar'; END IF;
 BEGIN
   PERFORM public.mcp_servicio(k,'consultar',args||jsonb_build_object('cuenta',gen_random_uuid()));
   RAISE EXCEPTION 'Aceptó otra cuenta';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REP_ORIGEN' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.rep_fuente_fiscal(gen_random_uuid(),pago_,original_);
   RAISE EXCEPTION 'Aceptó otra organización';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REP_ORIGEN' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,revision,actor)
    VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_);
   RAISE EXCEPTION 'Una reserva USD/USD nueva omitió su versión fiscal';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 RESET ROLE;
 IF EXISTS(SELECT FROM public.bbva_movimientos WHERE id=mov AND estado_conciliacion='Pendiente') THEN
   PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago_);
 END IF;
 -- Caso 08. Un abono idéntico de otro mes no acredita la fecha declarada.
 BEGIN
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     saldo,archivo,huella,ocurrencia,autor,origen)
   VALUES(otra_fecha,o,ct,'USD',date_trunc('month',dia)::date-1,'OTRA-FECHA','Cobro',100,100,'test.csv','otro',1,actor_,'qa-rep');
   PERFORM public.banco_operar(ct,'confirmar',jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),
    'partidas',jsonb_build_array(jsonb_build_object('linea',otra_fecha,'movimiento',mov,'importe',100,
     'motivo','Coincidencia de importe','version',(SELECT xmin::text FROM public.bbva_movimientos WHERE id=mov)))));
   IF NOT public.rep_fuente_fiscal(o,pago_,original_) @> '{"fechaDisputada":true,"conciliado":false}'
     THEN RAISE EXCEPTION 'La misma cifra de otro mes ocultó una fecha disputada'; END IF;
   RAISE EXCEPTION USING ERRCODE='QA008';
 EXCEPTION WHEN SQLSTATE 'QA008' THEN NULL; END;
 PERFORM public.banco_operar(ct,'confirmar',jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),
   'partidas',jsonb_build_array(jsonb_build_object('linea',ev,'movimiento',mov,'importe',100,
    'motivo','Soporte de laboratorio','version',(SELECT xmin::text FROM public.bbva_movimientos WHERE id=mov)))));
 SELECT id INTO STRICT id_aplicacion FROM public.banco_aplicaciones WHERE evidencia_id=ev;
 d:=public.mcp_servicio(k,'consultar',args);
 IF NOT d @> '{"conciliado":true,"pagosPrevios":0,"notasCredito":0,"numeroPagosPrevios":0,"fechaDisputada":false}'
   THEN RAISE EXCEPTION 'Falta el corte aplicado'; END IF;
 fiscal_:=jsonb_build_object('version',2,'versionFuente',d->'versionFuente','versionBanco',d->'versionBanco',
  'huellas',jsonb_build_object('factura',repeat('1',64),'original',repeat('2',64),'corte',repeat('3',64)),
  'evidencia',jsonb_build_object('pagosPrevios',0,'notasCredito',0,'numeroPagosPrevios',0),
  'calculo',jsonb_build_object('tipoCambio',17,'tipoCambioAnterior',16,'fuente','DOF · '||(dia-1),'fecha',dia,
   'iva',0,'ivaAnterior',0,'ivaMxn',0,'totalMxnAnterior',1600,'totalMxn',1700,'versionBanco',d->'versionBanco',
   'conciliado',true,'diferencias',jsonb_build_array('tipoCambio','totales'),'grupos','[]'::jsonb));
 solicitud:=jsonb_build_object('accion','proponer_rep','cuenta',ct,'original',original_,'clave',gen_random_uuid(),
  'pago',pago_,'revision',version_,'versionBanco',d->'versionBanco','actualizado',p.updated_at,'fiscal',fiscal_);
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',jsonb_set(solicitud,'{fiscal,calculo,fuente}','"Soporte · Aviso bancario"'));
   RAISE EXCEPTION 'El MCP aceptó una referencia manual';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 propuesta:=(public.mcp_servicio(k,'preparar',solicitud)->>'solicitud')::uuid;
 IF propuesta IS NULL OR public.mcp_servicio(k,'preparar',solicitud)->>'solicitud' IS DISTINCT FROM propuesta::text
  OR NOT public.mcp_validar_propuesta_rep(propuesta,o,pago_,original_,version_)
  OR NOT EXISTS(SELECT FROM public.mcp_propuestas_rep WHERE id=propuesta AND fiscal=fiscal_)
  THEN RAISE EXCEPTION 'Propuesta fiscal no reproducible'; END IF;
 -- Casos 13 y 14. Distinguir la repetición legítima de un cambio de revisión.
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',jsonb_set(solicitud,'{revision}',to_jsonb(repeat('b',64))));
   RAISE EXCEPTION 'Reutilizó la clave con otra revisión';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_CLAVE' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',jsonb_set(solicitud,'{clave}',to_jsonb(gen_random_uuid())));
   RAISE EXCEPTION 'Duplicó la propuesta vigente';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REP_ACTIVO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.mcp_propuestas_rep SET vence=clock_timestamp()-interval '1 minute' WHERE id=propuesta;
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
     revision,actor,fiscal,propuesta_mcp) VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_,propuesta);
   RAISE EXCEPTION 'Reservó con propuesta vencida';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(o,'contabilidad','cierre_periodo_fecha',to_jsonb(dia))
    ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
   PERFORM public.rep_fuente_fiscal(o,pago_,original_);
   RAISE EXCEPTION 'Aceptó el periodo cerrado';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_PERIODO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.tipos_cambio_dof SET usd_mxn=18 WHERE fecha=dia;
   IF public.mcp_validar_propuesta_rep(propuesta,o,pago_,original_,version_) THEN RAISE EXCEPTION 'Aceptó DOF obsoleto'; END IF;
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
     revision,actor,fiscal) VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_);
   RAISE EXCEPTION 'La reserva no comprobó la tasa';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 SELECT to_jsonb(b)||jsonb_build_object('aplicacion',to_jsonb(a)) INTO STRICT banco FROM public.bbva_movimientos b
  JOIN public.banco_aplicaciones a ON a.movimiento_id=b.id WHERE b.id=mov;
 SELECT jsonb_agg(to_jsonb(q) ORDER BY q.version) INTO cola FROM public.lp_outbox q WHERE q.org=o;
 -- Flujo por MCP en un subbloque independiente. Al revertirlo se comprueba
 -- también la misma propuesta decidida en la UI sin el permiso de ejecución.
 DECLARE acceso_ uuid; alterno uuid; contexto jsonb;
   recuperada jsonb:=jsonb_build_object('habilitado',true,'solicitud',propuesta);
   denegado constant jsonb:='{"habilitado":false}';
 BEGIN
   SELECT id INTO STRICT acceso_ FROM public.mcp_accesos WHERE huella=k;
   BEGIN
     SET LOCAL ROLE service_role;
     INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
       revision,actor,fiscal,propuesta_mcp,timbrado_via_mcp)
      VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_,propuesta,true);
     RAISE EXCEPTION 'Reservó con un permiso de preparación';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
   SET LOCAL ROLE authenticated;
   PERFORM public.mcp_permiso_rep(o,acceso_,true);
   alterno:=(public.mcp_erp(o,'crear','{"preparar":true}')->>'id')::uuid;
   PERFORM public.mcp_permiso_rep(o,alterno,true);
   RESET ROLE;
   IF public.mcp_rep_contexto((SELECT huella FROM public.mcp_accesos WHERE id=alterno),NULL,propuesta)
      IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Compartió la propuesta con otro acceso'; END IF;
   IF public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM recuperada
      OR public.mcp_rep_contexto(k,NULL,NULL,otra_cuenta,original_) IS DISTINCT FROM denegado
      OR public.mcp_rep_contexto(k,NULL,NULL,ct,NULL) IS DISTINCT FROM denegado
      OR public.mcp_rep_contexto(k,NULL,NULL,NULL,original_) IS DISTINCT FROM denegado
      OR public.mcp_rep_contexto(k,NULL,propuesta,ct,original_) IS DISTINCT FROM denegado
      OR public.mcp_rep_contexto((SELECT huella FROM public.mcp_accesos WHERE id=alterno),NULL,NULL,ct,original_)
         IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Recuperación sin identificar al titular'; END IF;
   BEGIN
     INSERT INTO public.mcp_propuestas_rep(acceso,organization_id,pago_id,cuenta,original,clave,revision,
       version_pago,version_banco,vence,fiscal)
      SELECT acceso,organization_id,pago_id,cuenta,original,gen_random_uuid(),revision,version_pago,version_banco,vence,fiscal
       FROM public.mcp_propuestas_rep WHERE id=propuesta;
     IF public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Recuperación ambigua'; END IF;
     RAISE SQLSTATE 'Z0002';
   EXCEPTION WHEN SQLSTATE 'Z0002' THEN NULL; END;
   BEGIN
     UPDATE public.mcp_propuestas_rep SET vence=clock_timestamp()-interval '1 second' WHERE id=propuesta;
     IF public.mcp_rep_contexto(k,NULL,propuesta) IS DISTINCT FROM denegado
       OR public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM denegado
     THEN RAISE EXCEPTION 'Propuesta vencida'; END IF;
     RAISE SQLSTATE 'Z0002';
   EXCEPTION WHEN SQLSTATE 'Z0002' THEN NULL; END;
   SET LOCAL ROLE service_role;
   contexto:=public.mcp_rep_contexto(k,NULL,propuesta);
   IF contexto IS DISTINCT FROM jsonb_build_object('habilitado',true,'actor',actor_,'org',o,'pago',pago_,'cuenta',ct,
      'original',upper(original_::text),'ambiente','sandbox','revision',version_,'versionBanco',d->'versionBanco',
      'folioOriginal','P21','folioSustituto',NULL)
   THEN RAISE EXCEPTION 'El contexto de servicio no corresponde a la propuesta'; END IF;
   BEGIN
     INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
       revision,actor,fiscal,propuesta_mcp,timbrado_via_mcp)
      VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,gen_random_uuid(),fiscal_,propuesta,true);
     RAISE EXCEPTION 'Reservó con actor distinto del titular';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
      revision,actor,fiscal,propuesta_mcp,timbrado_via_mcp)
     VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_,propuesta,true)
     RETURNING id INTO intento;
   BEGIN
     UPDATE public.sustituciones_rep SET fase='sin_timbre' WHERE id=intento;
     IF public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM denegado THEN RAISE EXCEPTION 'Recuperó un intento sin timbre'; END IF;
     RAISE SQLSTATE 'Z0002';
   EXCEPTION WHEN SQLSTATE 'Z0002' THEN NULL; END;
   BEGIN
     UPDATE public.sustituciones_rep SET fase='sin_timbre',timbrado_via_mcp=false WHERE id=intento;
     RAISE EXCEPTION 'Cambió el canal de emisión';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
   UPDATE public.sustituciones_rep SET fase='emitido',proveedor_nuevo='rep-nuevo',sustituto=nuevo,
     respaldo_nuevo=o||'/rep/'||nuevo||'.xml',folio=187,serie='P',timbrado=now() WHERE id=intento;
   RESET ROLE;
   UPDATE public.mcp_propuestas_rep SET vence=clock_timestamp()-interval '1 second' WHERE id=propuesta;
   IF public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM recuperada
      OR public.mcp_rep_contexto(k,NULL,propuesta) IS DISTINCT FROM contexto||'{"folioSustituto":"P187"}'::jsonb
   THEN RAISE EXCEPTION 'Perdió seguimiento tras vencer la propuesta usada'; END IF;
   BEGIN
     SET LOCAL ROLE authenticated;
     PERFORM public.mcp_permiso_rep(o,acceso_,false);
     SET LOCAL ROLE service_role;
     UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now(),cancelacion_via_mcp=true WHERE id=intento;
     RAISE EXCEPTION 'Canceló con autorización revocada entre los pasos';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.banco_operar(ct,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',
       jsonb_build_array(jsonb_build_object('vinculo',id_aplicacion,'motivo','Comprobación local'))));
     UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now(),cancelacion_via_mcp=true WHERE id=intento;
     RAISE EXCEPTION 'Canceló por MCP con aplicación revertida';
   EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_BANCO' THEN RAISE; END IF; END;
   SET LOCAL ROLE service_role;
   UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now(),cancelacion_via_mcp=true WHERE id=intento;
   BEGIN
     UPDATE public.sustituciones_rep SET fase='rechazada',cancelacion_via_mcp=false WHERE id=intento;
     RAISE EXCEPTION 'Cambió el canal de cancelación';
   EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
   UPDATE public.sustituciones_rep SET fase='finalizada',acuse=o||'/rep/'||upper(original_::text)||'-acuse.xml',
     cerrado=now() WHERE id=intento;
   IF public.mcp_rep_contexto(k,NULL,NULL,ct,original_) IS DISTINCT FROM recuperada
      OR public.mcp_rep_contexto(k,NULL,propuesta) IS DISTINCT FROM contexto||'{"folioSustituto":"P187"}'::jsonb
      OR NOT EXISTS(SELECT FROM public.sustituciones_rep WHERE id=intento AND fase='finalizada'
        AND timbrado_via_mcp AND cancelacion_via_mcp AND actor=actor_ AND cancela=actor_)
   THEN RAISE EXCEPTION 'Canje sin conservar los dos canales y responsables'; END IF;
   RAISE SQLSTATE 'Z0002';
 EXCEPTION WHEN SQLSTATE 'Z0002' THEN NULL; END;
 SET LOCAL ROLE service_role;
 INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
   revision,actor,fiscal,propuesta_mcp) VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_,propuesta)
   RETURNING id INTO intento;
 BEGIN
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,
     revision,actor,fiscal) VALUES(o,pago_,p.updated_at,original_,'rep-original',xml_,version_,actor_,fiscal_);
   RAISE EXCEPTION 'Se reservaron dos intentos';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   UPDATE public.sustituciones_rep SET fiscal=NULL,fase='sin_timbre' WHERE id=intento;
   RAISE EXCEPTION 'Se borró el expediente fiscal';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 -- Un intento sin timbre no habilita la búsqueda del sustituto.
 consulta:=jsonb_build_object('cuenta',ct,'uuid',upper(nuevo::text));
 IF public.mcp_servicio(k,'consultar',consulta)->>'total' IS DISTINCT FROM '0'
   THEN RAISE EXCEPTION 'Se anticipó al timbrado'; END IF;
 por_original:=public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'uuid',original_));
 IF por_original->>'total' IS DISTINCT FROM '1' OR por_original#>>'{documentos,0,id}' IS DISTINCT FROM f::text
   OR (por_original#>>'{documentos,0,uuid}')::uuid IS DISTINCT FROM u
   THEN RAISE EXCEPTION 'La búsqueda por REP debe devolver la factura y su UUID'; END IF;
 UPDATE public.sustituciones_rep SET fase='emitido',proveedor_nuevo='rep-nuevo',sustituto=nuevo,
  respaldo_nuevo=o||'/rep/'||nuevo||'.xml',folio=187,serie='P',timbrado=now() WHERE id=intento;
 por_original:=public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'uuid',original_));
 IF por_original#>>'{documentos,0,id}' IS DISTINCT FROM f::text
   OR por_original#>>'{documentos,0,pago}' IS DISTINCT FROM pago_::text
   OR por_original#>>'{documentos,0,fase}' IS DISTINCT FROM 'emitido'
   OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'folioRep',' p-187 ')) IS DISTINCT FROM por_original
   OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',otra_cuenta,'folioRep','P21'))->>'total' IS DISTINCT FROM '0'
   THEN RAISE EXCEPTION 'El folio del sustituto debe apuntar al mismo cobro y cuenta'; END IF;
 IF public.mcp_servicio(k,'consultar',consulta) IS DISTINCT FROM por_original
   OR public.mcp_servicio(k,'consultar',consulta||jsonb_build_object('cuenta',otra_cuenta))->>'total' IS DISTINCT FROM '0'
   THEN RAISE EXCEPTION 'Sustituto emitido fuera de su cuenta o sin factura'; END IF;
 BEGIN
   PERFORM public.mcp_servicio(k,'consultar',consulta||jsonb_build_object('cuenta',gen_random_uuid()));
   RAISE EXCEPTION 'Aceptó cuenta ajena o inexistente para buscar un REP';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_ACCESO' THEN RAISE; END IF; END;
 RESET ROLE;
 BEGIN
   PERFORM public.banco_operar(ct,'revertir',jsonb_build_object('solicitud',gen_random_uuid(),'partidas',
     jsonb_build_array(jsonb_build_object('vinculo',id_aplicacion,'motivo','Revertir en la prueba'))));
   UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now() WHERE id=intento;
   RAISE EXCEPTION 'Canceló con aplicación revertida';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_BANCO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.organization_members SET role='tesorero' WHERE user_id=actor_ AND organization_id=o;
   UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now() WHERE id=intento;
   RAISE EXCEPTION 'Canceló con rol revocado';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'LC_REP_SUSTITUCION_PERMISO' THEN RAISE; END IF; END;
 UPDATE public.mcp_propuestas_rep SET vence=clock_timestamp()-interval '1 second' WHERE id=propuesta;
 SET LOCAL ROLE service_role;
 UPDATE public.sustituciones_rep SET fase='cancelando',cancela=actor_,solicitado=now() WHERE id=intento;
 por_original:=public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'uuid',original_));
 IF por_original#>>'{documentos,0,paridadPuente,estado}' IS DISTINCT FROM 'sustitucion_pendiente'
   OR por_original#>>'{documentos,0,paridadPuente,origenRep}'='rep_sustituto'
   THEN RAISE EXCEPTION 'No anticipar la paridad del sustituto'; END IF;
 IF public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'uuid',nuevo)) IS DISTINCT FROM por_original
   OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'folioRep','P21')) IS DISTINCT FROM por_original
   OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'folioRep','P187')) IS DISTINCT FROM por_original
   OR NOT (por_original#>'{documentos,0}' @> jsonb_build_object('fase','cancelando','conciliado',true,
     'folioOriginal','P21','folioSustituto','P187','pago',pago_,'acuseArchivado',false,
     'fuenteRep','Registro local · sin fecha de verificación'))
   OR (SELECT uuid_rep::uuid FROM public.pagos_factura WHERE id=pago_) IS DISTINCT FROM original_
   THEN RAISE EXCEPTION 'El sustituto debe localizar la factura sin anticipar el canje'; END IF;
 BEGIN
   UPDATE public.sustituciones_rep SET fase='rechazada' WHERE id=intento;
   IF public.mcp_servicio(k,'consultar',consulta)#>>'{documentos,0,fase}' IS DISTINCT FROM 'rechazada'
     THEN RAISE EXCEPTION 'Rechazo no visible'; END IF;
   RAISE SQLSTATE 'Z0001';
 EXCEPTION WHEN SQLSTATE 'Z0001' THEN NULL; END;
 UPDATE public.sustituciones_rep SET fase='finalizada',acuse=o||'/rep/'||upper(original_::text)||'-acuse.xml',
   folio_original='P999',cerrado=now() WHERE id=intento;
 por_original:=public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'folioRep','P21'));
 IF por_original->>'total' IS DISTINCT FROM '1' OR NOT (por_original#>'{documentos,0}' @>
    jsonb_build_object('id',f,'uuid',u,'pago',pago_,'fase','finalizada','folioOriginal','P21',
      'folioRep','P187','folioSustituto','P187','acuseArchivado',true,'conciliado',true))
    OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'folioRep','P187')) IS DISTINCT FROM por_original
    THEN RAISE EXCEPTION 'Se perdió el folio original tras el canje'; END IF;
 IF public.mcp_servicio(k,'consultar',consulta) IS DISTINCT FROM por_original
   OR public.mcp_servicio(k,'consultar',jsonb_build_object('cuenta',ct,'uuid',original_)) IS DISTINCT FROM por_original
   THEN RAISE EXCEPTION 'Tras el canje, ambos UUID deben localizar la misma factura una sola vez'; END IF;
 RESET ROLE;
 paridad:=public.lp_paridad_cobro(o,pago_);
 IF paridad IS NULL OR NOT paridad @> '{"estado":"discrepancia","tcCobro":16,"tcRep":17,"discrepancia":true}'
    OR por_original#>'{documentos,0,paridadPuente}' IS DISTINCT FROM paridad
    OR (SELECT public._mcp_linea_pagina(e,0,0,NULL)#>'{historial,0,documentos,0,paridadPuente}'
         FROM public.banco_evidencias e WHERE e.id=ev) IS DISTINCT FROM paridad
    THEN RAISE EXCEPTION 'La búsqueda y la aplicación deben mostrar el mismo TC que el puente'; END IF;
 SELECT to_jsonb(b)||jsonb_build_object('aplicacion',to_jsonb(a)) INTO STRICT actual FROM public.bbva_movimientos b
  JOIN public.banco_aplicaciones a ON a.movimiento_id=b.id WHERE b.id=mov;
 IF actual IS DISTINCT FROM banco OR NOT EXISTS(SELECT FROM public.pagos_factura q WHERE q.id=pago_ AND q.uuid_rep::uuid=nuevo
   AND q.rep_cancelado_uuid::uuid=original_ AND q.monto=p.monto AND q.moneda=p.moneda AND q.tipo_cambio=p.tipo_cambio
   AND q.diferencia_cambiaria_mxn=p.diferencia_cambiaria_mxn AND q.monto_aplicado_factura=p.monto_aplicado_factura)
   OR (SELECT count(*) FROM public.pagos_factura WHERE factura_id=f)<>1
   OR (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.version) FROM public.lp_outbox q WHERE q.org=o) IS DISTINCT FROM cola
   THEN RAISE EXCEPTION 'Se alteró el dinero, la aplicación o la cola'; END IF;
 IF NOT public.mcp_servicio(k,'consultar',args||jsonb_build_object('vista','rep_estado','solicitud',propuesta)) @>
   jsonb_build_object('fase','finalizada','estadoPropuesta','utilizada','sustituto',upper(nuevo::text),'conciliado',true,
     'paridadPuente',paridad)
   THEN RAISE EXCEPTION 'Falta seguimiento del original'; END IF;
 -- Caso 09. Dos remesas (3 y 6 cobros) y un abono del mismo nominal. Cada
 -- vínculo se confirma por el RPC bancario y se lee por ambos canales.
 DECLARE i integer; n integer; partidas jsonb; lote jsonb; recibos uuid[]; folios uuid[];
  doc uuid:=gen_random_uuid(); abonos jsonb; aviso uuid;
 BEGIN
  INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
    VALUES(ct,'qa-remesas','prueba','remesas.pdf',actor_);
  INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
    VALUES(doc,o,ct,'qa-remesas','USD',dia,dia,'empresa','AAA010101AAA',sha256(convert_to('simulada','UTF8')),1,1);
  SELECT jsonb_agg(jsonb_build_object('id',gen_random_uuid(),'date',dia,'amount',valor*100))
    INTO abonos FROM unnest(ARRAY[3,6,1]) valor;
  INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
    VALUES(doc,1,'manual','verified',jsonb_build_object('opening',0,'closing',1000,'credits',1000,
      'debits',0,'creditCount',3,'debitCount',0,'lines',abonos),actor_,now());
  FOREACH n IN ARRAY ARRAY[3,6,1] LOOP
   partidas:='[]'; recibos:='{}'; folios:='{}';
   SELECT x.id INTO STRICT ev FROM jsonb_to_recordset(abonos) x(id uuid,amount numeric) WHERE x.amount=100*n;
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     saldo,archivo,huella,ocurrencia,autor,origen)
   VALUES(ev,o,ct,'USD',dia,'REMESA-'||n,'Laboratorio',100*n,100*n,'remesas.pdf','remesa-'||n,1,actor_,'qa-remesas');
   FOR i IN 1..n LOOP
    f:=gen_random_uuid(); u:=gen_random_uuid(); original_:=gen_random_uuid();
    INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
     metodo_pago,fecha_emision,fecha_vencimiento,estado,tipo_cambio,ambiente)
    VALUES(f,o,cliente,'Pruebas','QA-R-'||n||'-'||i,100,0,100,'USD','PPD',dia-1,dia+30,'Borrador',16,'sandbox');
    INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(f,o,'Flete',1,100,100,'USD');
    UPDATE public.facturas SET estado='Emitida',uuid_fiscal=u,factura_xml_backup_path=o||'/emitidas/'||u||'.xml' WHERE id=f;
    SET LOCAL ROLE authenticated;
    pago_:=(public.registrar_pago_factura_atomico(f,dia,100,'USD',16,100,'03','REMESA-'||n,'',0,ct,gen_random_uuid())->>'pago_id')::uuid;
    RESET ROLE;
    UPDATE public.pagos_factura SET estado_rep='Timbrado',uuid_rep=original_,ambiente='sandbox',
     rep_xml_backup_path=o||'/rep/'||original_||'.xml',facturapi_rep_id='rep-'||n||'-'||i,
     serie_rep='P',folio_rep=15 WHERE id=pago_;
    IF n=3 AND i<=2 THEN
      consulta:=public._mcp_consulta(o,jsonb_build_object('cuenta',ct,'folioRep','P15'));
      IF consulta->>'total' IS DISTINCT FROM i::text OR (consulta->>'ambiguo')::boolean IS DISTINCT FROM (i>1)
        OR NOT (consulta->'documentos' @> jsonb_build_array(jsonb_build_object('id',f,'pago',pago_)))
        THEN RAISE EXCEPTION 'Se omitió un cobro de folio homónimo'; END IF;
    END IF;
    SELECT id INTO STRICT mov FROM public.bbva_movimientos WHERE pago_factura_id=pago_;
    IF EXISTS(SELECT FROM public.bbva_movimientos WHERE id=mov AND estado_conciliacion='Pendiente') THEN
      PERFORM public.conciliar_movimiento_pago(mov,'cxc',pago_);
    END IF;
    partidas:=partidas||jsonb_build_object('linea',ev,'movimiento',mov,'importe',100,
      'versionLinea',(SELECT public.banco_version_linea(b) FROM public.banco_evidencias b WHERE b.id=ev),
      'versionSaldo',(SELECT public.banco_version_saldo(m,0) FROM public.bbva_movimientos m WHERE m.id=mov),
      'motivo','Desglose documentado','version',(SELECT xmin::text FROM public.bbva_movimientos WHERE id=mov));
    recibos:=array_append(recibos,pago_); folios:=array_append(folios,original_);
   END LOOP;
   lote:=jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),'partidas',partidas);
   BEGIN
     PERFORM public.banco_operar(ct,'confirmar',jsonb_set(lote,'{partidas,0,importe}','101'));
     RAISE EXCEPTION 'Excedió lo disponible';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_EXCESO' THEN RAISE; END IF; END;
   IF n>1 THEN
     BEGIN
       PERFORM public.banco_operar(ct,'confirmar',lote);
       RAISE EXCEPTION 'Remesa fiscal confirmada sin aviso';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_AVISO' THEN RAISE; END IF; END;
     PERFORM public.banco_expediente_cobro(ev,'guardar',jsonb_build_object('version',1,
       'versionLinea',partidas#>>'{0,versionLinea}','partidas',partidas,'motivo','Cotejo del reparto en USD',
       'archivo',encode(convert_to('%PDF-1.4 aviso sintético %%EOF','UTF8'),'base64')));
     aviso:=(public.banco_expediente_cobro(ev,'consultar','{}')#>>'{historial,0,id}')::uuid;
     lote:=lote||jsonb_build_object('avisoId',aviso);
   END IF;
   PERFORM public.banco_operar(ct,'confirmar',lote);
   PERFORM public.banco_operar(ct,'confirmar',lote);
   IF (SELECT sum(importe) FROM public.banco_aplicaciones WHERE evidencia_id=ev) IS DISTINCT FROM n*100
     THEN RAISE EXCEPTION 'Se duplicó una aplicación'; END IF;
   FOR i IN 1..n LOOP
     d:=public.rep_fuente_fiscal(o,recibos[i],folios[i]);
     IF d->>'conciliado' IS DISTINCT FROM 'true' OR d IS DISTINCT FROM
       public.mcp_servicio(k,'consultar',args||jsonb_build_object('original',folios[i])) THEN
       RAISE EXCEPTION 'El reparto no acreditó cada cobro'; END IF;
   END LOOP;
  END LOOP;
 END;
END $test$;
ROLLBACK;
