-- D01-D03, D05-D08. Datos ficticios y transacción revertida. Sin red ni servicios externos.
BEGIN;
SET LOCAL ROLE postgres;
DO $test$
#variable_conflict use_variable
DECLARE
 admin_plataforma uuid:=gen_random_uuid(); externo uuid:=gen_random_uuid();
 org uuid:=gen_random_uuid(); otra uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); otro uuid:=gen_random_uuid();
 cta uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid();
 venta uuid:=gen_random_uuid(); compra uuid:=gen_random_uuid(); hoy date:=public.fecha_negocio_mx();
 fecha date:=(date_trunc('month',public.fecha_negocio_mx())-interval '2 months')::date;
 renovada jsonb; h_renovada text; listado jsonb; reloj timestamptz; vigente uuid;
 token jsonb; huella text; lectura text; propuesta jsonb; detalle jsonb; acuse jsonb; entrada jsonb;
 caso text; linea uuid; invitado uuid; mov uuid:=gen_random_uuid(); saldo numeric; n int; auth_jwt text;
 oauth_id uuid;
 issuer text:='https://id.example.test';
BEGIN
 IF has_function_privilege('authenticated','public.mcp_servicio(text,text,jsonb)','EXECUTE')
   OR has_function_privilege('service_role','public.mcp_erp(uuid,text,jsonb)','EXECUTE')
   OR has_function_privilege('anon','public.mcp_erp(uuid,text,jsonb)','EXECUTE')
   OR has_function_privilege('authenticated','public._mcp_aplicar(public.mcp_solicitudes)','EXECUTE')
   OR has_table_privilege('authenticated','public.mcp_solicitudes','SELECT')
   OR has_table_privilege('service_role','public.mcp_accesos','SELECT')
   OR has_table_privilege('service_role','public.mcp_oauth_accesos','SELECT')
   OR has_function_privilege('authenticated','public.mcp_oauth_servicio(text,text,text,boolean,text,jsonb)','EXECUTE')
   OR has_function_privilege('anon','public.mcp_oauth_alta(uuid,uuid,text,text,text,boolean,timestamptz)','EXECUTE')
   THEN RAISE EXCEPTION 'ACL abierta'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(org,'Prueba de propuestas'),(otra,'Empresa ajena');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES
  (admin_plataforma,admin_plataforma||'@example.test','{"skip_auto_org":true}'),
  (externo,externo||'@example.test','{"skip_auto_org":true}'),
  (actor,actor||'@example.test','{"skip_auto_org":true}'),(otro,otro||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role,created_at)
  VALUES(otra,externo,'contador',now()),(org,actor,'contador',now()-interval '1 day'),(org,otro,'contador',now());
 INSERT INTO public.user_roles(user_id,role) VALUES(admin_plataforma,'super_admin'),(externo,'contador'),(actor,'contador'),(otro,'contador') ON CONFLICT DO NOTHING;
 auth_jwt:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 PERFORM set_config('request.jwt.claims',auth_jwt,true);
 INSERT INTO public.super_admin_org_activa(user_id,organization_id) VALUES(admin_plataforma,org);
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,numero_cuenta,saldo_inicial,fecha_saldo_inicial)
  VALUES(cta,org,'Prueba','BBVA','MXN','0000012345',5000,fecha-2);
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,org,'Prueba','abc@example.test');
 INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
   metodo_pago,fecha_emision,fecha_vencimiento,estado)
  VALUES(venta,org,cliente,'Prueba','TEST-COBRO',1000,0,1000,'MXN','PPD',fecha-1,hoy+1,'Borrador');
 INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
  VALUES(venta,org,'Transporte',1,1000,1000,'MXN');
 UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=venta;
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
  VALUES(proveedor,org,'Prueba Asia','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,org,'Transporte');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
   folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,estado_aprobacion,justificacion_sin_vinculo)
  VALUES(compra,org,proveedor,'Prueba Asia',categoria,'TEST-101','EX-123',fecha-1,hoy+1,'MXN',400,0,400,
   'Vigente','aprobada','Prueba de pago anterior al arranque de embarques');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
  VALUES(org,'AAA010101AAA',fecha-2,'paused',true,false,false,'prueba','temporal');
 INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,referencia,concepto,abono,cargo,hash_dedupe,importado_por)
  VALUES(mov,org,cta,fecha,'vincular','Registro previo',12500,0,mov::text,actor);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cta,'fixture','ABC','prueba.pdf',actor);
 INSERT INTO public.banco_evidencias(organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,archivo,huella,ocurrencia,autor,origen)
 SELECT org,cta,'MXN',x.fecha,x.ref,'Texto del documento: no es autorización',x.importe,'prueba.pdf',x.ref,1,actor,'fixture'
 FROM (VALUES(fecha,'vincular',12500),(fecha+1,'aclarar',40),(fecha+2,'cobro',1000),
   (fecha+35,'pago',-400),(fecha+37,'pendiente',-12)) AS x(fecha,ref,importe);
 auth_jwt:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 PERFORM set_config('request.jwt.claims',auth_jwt,true);
 SET LOCAL ROLE authenticated;
 BEGIN
   PERFORM public.mcp_erp(otra,'crear','{"preparar":true}'); RAISE EXCEPTION 'Otra empresa';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 token:=public.mcp_erp(org,'crear','{"preparar":true}');
 huella:=encode(sha256(convert_to(token->>'token','UTF8')),'hex');
 lectura:=encode(sha256(convert_to(public.mcp_erp(org,'crear','{"preparar":false}')->>'token','UTF8')),'hex');
 IF public.mcp_erp(org,'bandeja',jsonb_build_object('cuenta',cta))::text LIKE '%lc_mcp_%'
 THEN RAISE EXCEPTION 'Se volvió a mostrar el secreto'; END IF;
 -- La renovación valida ambas claves y deja intactos los datos de la prueba financiera.
 BEGIN
   SET LOCAL ROLE postgres;
   vigente:=(token->>'id')::uuid;
   IF (SELECT extract(epoch FROM k.vence-k.creado) FROM public.mcp_accesos k WHERE k.id=vigente)<>604800
   THEN RAISE EXCEPTION 'La vigencia no equivale a 168 horas'; END IF;
   reloj:=clock_timestamp()+interval '12 hours';
   UPDATE public.mcp_accesos SET vence=reloj WHERE id=vigente;
   SET LOCAL ROLE authenticated;
   listado:=public.mcp_erp(org,'conexiones','{}');
   IF listado->>'rfc' IS DISTINCT FROM 'AAA010101AAA' OR listado::text LIKE '%lc_mcp_%'
     OR listado::text LIKE '%huella%' OR NOT EXISTS(SELECT FROM jsonb_array_elements(listado->'accesos') e
       WHERE (e->>'id')::uuid=vigente AND e->>'estado'='por_vencer' AND (e->>'vence')::timestamptz=reloj)
   THEN RAISE EXCEPTION 'Listado sensible o vencimiento previo alterado'; END IF;
   renovada:=public.mcp_erp(org,'renovar',jsonb_build_object('id',vigente,'preparar',false,'nombre','otro'));
   h_renovada:=encode(sha256(convert_to(renovada->>'token','UTF8')),'hex');
   BEGIN
     PERFORM public.mcp_erp(org,'renovar',jsonb_build_object('id',vigente));
     RAISE EXCEPTION 'Reemplazo duplicado';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_RENOVACION' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.mcp_erp(org,'completar_renovacion',jsonb_build_object('id',renovada->>'id'));
     RAISE EXCEPTION 'Rotación sin conexión';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_RENOVACION' THEN RAISE; END IF; END;
   PERFORM public.mcp_erp(org,'crear','{"nombre":"Prueba 4","preparar":false}');
   PERFORM public.mcp_erp(org,'crear','{"nombre":"Prueba 5","preparar":false}');
   BEGIN
     PERFORM public.mcp_erp(org,'crear','{"nombre":"Prueba 6","preparar":false}');
     RAISE EXCEPTION 'Se excedió el cupo';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_MAXIMO' THEN RAISE; END IF; END;
   PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',otro,'role','authenticated')::text,true);
   BEGIN
     PERFORM public.mcp_erp(org,'revocar',jsonb_build_object('id',renovada->>'id'));
     RAISE EXCEPTION 'Otro usuario revocó';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   IF public.mcp_servicio(huella,'contexto','{}')->>'preparar' IS DISTINCT FROM 'true'
      OR public.mcp_servicio(h_renovada,'contexto','{}')->>'preparar' IS DISTINCT FROM 'true'
      OR public.mcp_servicio(h_renovada,'conectado','{}')->>'ok' IS DISTINCT FROM 'true'
   THEN RAISE EXCEPTION 'Rotación alteró los permisos o no validó ambas claves'; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claims',auth_jwt,true);
   PERFORM public.mcp_erp(org,'completar_renovacion',jsonb_build_object('id',renovada->>'id'));
   PERFORM public.mcp_erp(org,'completar_renovacion',jsonb_build_object('id',renovada->>'id'));
   listado:=public.mcp_erp(org,'conexiones','{}');
   IF NOT EXISTS(SELECT FROM jsonb_array_elements(listado->'accesos') e
       WHERE e->>'id'=renovada->>'id' AND e->>'renovacion_de'=vigente::text
         AND e->>'estado'='conectada' AND e->>'ultimo_uso' IS NOT NULL)
     OR NOT EXISTS(SELECT FROM jsonb_array_elements(listado->'accesos') e
       WHERE e->>'id'=vigente::text AND e->>'estado'='revocada')
   THEN RAISE EXCEPTION 'Historial de renovación o actividad incorrecto'; END IF;
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   BEGIN
     PERFORM public.mcp_servicio(huella,'contexto','{}');
     RAISE EXCEPTION 'Clave anterior aceptada';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   SET LOCAL ROLE postgres;
   UPDATE public.mcp_accesos SET vence=clock_timestamp() WHERE id=(renovada->>'id')::uuid;
   SET LOCAL ROLE service_role;
   BEGIN
     PERFORM public.mcp_servicio(h_renovada,'contexto','{}');
     RAISE EXCEPTION 'Clave aceptada en el límite de vencimiento';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RAISE EXCEPTION USING ERRCODE='P0010', MESSAGE='Revertir casos de renovación';
 EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL;
 END;
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 oauth_id:=public.mcp_oauth_alta(org,actor,issuer,'operador','cliente-lc',true,clock_timestamp()+interval '7 days');
 IF public.mcp_oauth_servicio(issuer,'operador','cliente-lc',false,'contexto','{}')<>
   jsonb_build_object('profileId',oauth_id,'scope','read')
   OR public.mcp_oauth_servicio(issuer,'operador','cliente-lc',true,'contexto','{}')->>'scope'<>'prepare'
   THEN RAISE EXCEPTION 'Concesión OAuth distinta'; END IF;
 BEGIN
   PERFORM public.mcp_oauth_servicio(issuer,'operador','cliente-lc',false,'preparar','{}');
   RAISE EXCEPTION 'OAuth elevó lectura';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_oauth_servicio(issuer,'operador','cliente-lp',true,'contexto','{}');
   RAISE EXCEPTION 'OAuth intercambió clientes';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 SET LOCAL ROLE authenticated;
 PERFORM set_config('request.jwt.claims',auth_jwt,true);
 PERFORM public.mcp_erp(org,'revocar',jsonb_build_object('id',oauth_id));
 SET LOCAL ROLE service_role;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 BEGIN
   PERFORM public.mcp_oauth_servicio(issuer,'operador','cliente-lc',true,'contexto','{}');
   RAISE EXCEPTION 'OAuth ignoró revocación';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_servicio(lectura,'preparar','{}'); RAISE EXCEPTION 'Lectura preparó';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 FOREACH caso IN ARRAY ARRAY['aprobar','rechazar','cerrar','transferir','dictamen','crear'] LOOP
   BEGIN
     PERFORM public.mcp_servicio(huella,caso,'{}'); RAISE EXCEPTION 'Acción admitida %',caso;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 detalle:=public.mcp_servicio(lectura,'consultar',jsonb_build_object('cuenta',cta,'inicio',fecha,'fin',hoy));
 IF jsonb_array_length(detalle->'meses')<>2 OR detalle#>>'{meses,0,abonos}'<>'13540.00'
  OR (detalle#>>'{meses,1,cargos}')::numeric<>412 OR detalle::text LIKE '%0000012345%' THEN RAISE EXCEPTION 'Resumen incorrecto %',detalle; END IF;
 IF public.mcp_servicio(lectura,'consultar',jsonb_build_object('cuenta',cta,'folio','TEST-COBRO'))#>>'{documentos,0,id}' IS DISTINCT FROM venta::text
 THEN RAISE EXCEPTION 'Folio incorrecto'; END IF;
 IF public.mcp_servicio(lectura,'consultar',jsonb_build_object('cuenta',cta,'folio','TEST-101'))#>>'{documentos,0,folioProveedor}' IS DISTINCT FROM 'EX-123'
   OR public.mcp_servicio(lectura,'consultar',jsonb_build_object('cuenta',cta,'folio','EX-123'))#>>'{documentos,0,folioInterno}' IS DISTINCT FROM 'TEST-101'
   OR public.mcp_servicio(lectura,'consultar',jsonb_build_object('cuenta',cta,'folio','SIN-HALLAZGO'))#>>'{siguientePaso}' IS DISTINCT FROM 'consultar_boveda'
   THEN RAISE EXCEPTION 'Folios o estado de Bóveda incorrectos'; END IF;
 SET LOCAL ROLE postgres;
 IF public._mcp_documentos(org,jsonb_build_object('cuenta',cta,'uuid',(SELECT uuid_fiscal FROM public.facturas WHERE id=venta)))#>>'{documentos,0,id}' IS DISTINCT FROM venta::text
   THEN RAISE EXCEPTION 'No localizó por UUID'; END IF;
 FOREACH caso IN ARRAY ARRAY['vincular','aclarar','cobro','pago','pendiente'] LOOP
   SELECT id INTO STRICT linea FROM public.banco_evidencias b WHERE b.cuenta_id=cta AND b.referencia=caso;
   entrada:=jsonb_strip_nulls(jsonb_build_object('accion',CASE WHEN caso='pendiente' THEN 'aclarar' ELSE caso END,
     'motivo','Prueba autorizada','linea',linea,'clave',gen_random_uuid(),'destino',
     CASE caso WHEN 'vincular' THEN mov WHEN 'cobro' THEN venta WHEN 'pago' THEN compra END));
   saldo:=public.saldo_cuenta_bancaria(cta);
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   propuesta:=public.mcp_servicio(huella,'preparar',entrada);
   IF propuesta IS DISTINCT FROM public.mcp_servicio(huella,'preparar',entrada) THEN RAISE EXCEPTION 'Propuesta duplicada'; END IF;
   BEGIN
     PERFORM public.mcp_servicio(huella,'preparar',entrada||'{"motivo":"distinto"}'); RAISE EXCEPTION 'Clave alterada';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_CLAVE' THEN RAISE; END IF; END;
   SET LOCAL ROLE authenticated;
   entrada:=jsonb_build_object('id',propuesta->>'id','cuenta',cta,'version',propuesta->>'version','motivo','Revisada en ERP');
   FOREACH invitado IN ARRAY ARRAY[otro,externo,admin_plataforma] LOOP
     PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',invitado,'role','authenticated')::text,true);
     BEGIN
       PERFORM public.mcp_erp(org,'detalle',entrada); RAISE EXCEPTION 'Enlace reenviado';
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     BEGIN
       PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Otro usuario autorizó';
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     IF invitado=admin_plataforma THEN
       IF public.org_scope() IS DISTINCT FROM org THEN RAISE EXCEPTION 'No se seleccionó empresa'; END IF;
       BEGIN
         PERFORM public.mcp_erp(org,'crear','{"preparar":true}'); RAISE EXCEPTION 'Administrador sin rol financiero';
       EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     END IF;
   END LOOP;
   PERFORM set_config('request.jwt.claims',auth_jwt,true);
   detalle:=public.mcp_erp(org,'detalle',entrada);
   IF detalle#>>'{puente,pausa}' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'La pausa contable no se refleja'; END IF;
   IF detalle->>'version' IS DISTINCT FROM propuesta->>'version' OR public.saldo_cuenta_bancaria(cta)<>saldo
     THEN RAISE EXCEPTION 'El enlace cambió saldos'; END IF;
   BEGIN
     PERFORM public.mcp_erp(org,'aprobar',entrada||'{"version":"otra"}'); RAISE EXCEPTION 'Versión alterada';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
   SET LOCAL ROLE postgres;
   IF caso='pendiente' THEN EXIT; END IF;
   IF caso='cobro' THEN
     BEGIN
       UPDATE public.cuentas_bancarias SET saldo_inicial=saldo_inicial+1 WHERE id=cta;
       PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Saldo diferente';
     EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
   END IF;
   SET LOCAL ROLE authenticated;
   acuse:=public.mcp_erp(org,'aprobar',entrada)->'acuse';
   IF acuse->>'estado' IS DISTINCT FROM 'registrada' OR acuse IS DISTINCT FROM public.mcp_erp(org,'aprobar',entrada)->'acuse'
   THEN RAISE EXCEPTION 'No recuperó el acuse'; END IF;
   SET LOCAL ROLE postgres;
   IF public.saldo_cuenta_bancaria(cta) IS DISTINCT FROM (detalle#>>'{resumen,saldoFinal}')::numeric
   THEN RAISE EXCEPTION 'Saldo inesperado'; END IF;
 END LOOP;
 FOREACH caso IN ARRAY ARRAY['suspension_local','suspension_remota','revoked','connecting','sin_credencial'] LOOP
   BEGIN
     UPDATE public.lp_connections c SET suspended=(caso='suspension_local'), remote_suspended=(caso='suspension_remota'),
       state=CASE WHEN caso IN ('revoked','connecting') THEN caso ELSE 'paused' END,
       credential=CASE WHEN caso='sin_credencial' THEN NULL ELSE 'temporal' END
     WHERE c.org=org;
     BEGIN
       PERFORM public.mcp_servicio(huella,'contexto','{}'); RAISE EXCEPTION 'Se aceptó el token tras %',caso;
     EXCEPTION WHEN insufficient_privilege THEN NULL; END;
     PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Se permitió decidir tras %',caso;
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 END LOOP;
 BEGIN
   INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
    VALUES(org,'contabilidad','cierre_periodo_fecha',to_jsonb(hoy::text));
   PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Periodo cerrado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_PERIODO' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.mcp_solicitudes SET vence=now()-interval '1 second' WHERE id=(entrada->>'id')::uuid;
   PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Solicitud vencida';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_VENCIDA' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.organization_members SET role='customer_service' WHERE user_id=actor AND organization_id=org;
   PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Rol retirado';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM public.mcp_erp(org,'revocar',jsonb_build_object('id',token->>'id'));
 BEGIN
   PERFORM public.mcp_servicio(huella,'consultar','{}'); RAISE EXCEPTION 'Credencial revocada';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_erp(org,'aprobar',entrada); RAISE EXCEPTION 'Solicitud revocada';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   vigente:=public.mcp_oauth_alta(org,actor,'https://oauth.example.test','sujeto-semanal','cliente-semanal',
     true,clock_timestamp()+interval '30 days');
   IF public.mcp_oauth_servicio('https://oauth.example.test','sujeto-semanal','cliente-semanal',true,'conectado','{}')->>'ok'
      IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'No se guardó la actividad OAuth'; END IF;
   SET LOCAL ROLE postgres;
   IF (SELECT extract(epoch FROM k.vence-k.creado) FROM public.mcp_accesos k WHERE k.id=vigente)<>604800
   THEN RAISE EXCEPTION 'OAuth superó siete días'; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claims',auth_jwt,true);
   listado:=public.mcp_erp(org,'conexiones','{}');
   IF NOT EXISTS(SELECT FROM jsonb_array_elements(listado->'accesos') e WHERE e->>'id'=vigente::text
     AND e->>'modo'='oauth' AND e->>'ultimo_uso' IS NOT NULL)
   THEN RAISE EXCEPTION 'No identifica la sesión OAuth'; END IF;
   BEGIN
     PERFORM public.mcp_erp(org,'renovar',jsonb_build_object('id',vigente));
     RAISE EXCEPTION 'OAuth se convirtió a clave manual';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_RENOVACION' THEN RAISE; END IF; END;
   PERFORM public.mcp_erp(org,'revocar',jsonb_build_object('id',vigente));
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   BEGIN
     PERFORM public.mcp_oauth_servicio('https://oauth.example.test','sujeto-semanal','cliente-semanal',true,'contexto','{}');
     RAISE EXCEPTION 'OAuth revocado funcionó';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   RAISE EXCEPTION USING ERRCODE='P0010', MESSAGE='Revertir casos de OAuth';
 EXCEPTION WHEN SQLSTATE 'P0010' THEN NULL;
 END;
 SELECT count(*) INTO n FROM public.banco_aplicaciones WHERE autor=actor;
 IF n<>3 OR (SELECT count(*) FROM public.pagos_factura WHERE factura_id=venta)<>1
 OR (SELECT count(*) FROM public.pagos_proveedor WHERE proveedor_factura_id=compra)<>1
 OR EXISTS(SELECT FROM public.lp_connections WHERE lp_connections.org=org AND (state<>'paused' OR suspended OR remote_suspended))
 OR EXISTS(SELECT FROM public.lp_outbox WHERE lp_outbox.org=org AND (attempts>0 OR poliza_id IS NOT NULL OR status<>'queued')) THEN RAISE EXCEPTION 'Duplicados o se alteró el puente'; END IF;
END $test$;
ROLLBACK;
