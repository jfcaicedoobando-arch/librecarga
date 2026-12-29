-- Dos, tres y seis cobros independientes, aviso obligatorio, versión y acuse.
-- Todos los datos son sintéticos. Se revierten también los roles y la cola.
BEGIN;
SET LOCAL ROLE postgres;
DO $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 cuenta uuid:=gen_random_uuid(); linea uuid; documento uuid; dia date; n int; i int;
 factura uuid; pago uuid; apunte uuid; ignorado uuid; monto numeric; total numeric;
 sesion text:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 hash text; lectura text; consulta jsonb; mcp jsonb; pago_directo jsonb; editable jsonb; intento jsonb;
 datos jsonb; reparto jsonb; peticion jsonb; opcion jsonb; propuesta jsonb; prueba jsonb; aviso uuid; saldo numeric;
BEGIN
 IF EXISTS (SELECT FROM pg_proc p WHERE p.pronamespace='public'::regnamespace
   AND p.proname IN ('_ag09_apunte','_ag09_partidas','_ag09_aviso','_ag09_reparto','_ag09_linea',
     '_ag09_comparar_lote','_ag09_posibilidades')
   AND (p.prosecdef OR has_function_privilege('service_role',p.oid,'EXECUTE')
     OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('anon',p.oid,'EXECUTE')))
   THEN RAISE EXCEPTION 'Auxiliar de conciliación abierto'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Cobranza de laboratorio');
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'contador');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT DO NOTHING;
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'QA','qa@example.test');
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial,activa)
   VALUES(cuenta,empresa,'Prueba','BBVA','MXN',0,public.fecha_negocio_mx()-30,true);
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,suspended,remote_suspended,company,credential)
   VALUES(empresa,'AAA010101AAA',public.fecha_negocio_mx()-15,'paused',true,false,false,'prueba','clave-sintetica');
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 SELECT encode(sha256(convert_to(public.mcp_erp(empresa,'crear','{"preparar":true}')->>'token','UTF8')),'hex') INTO hash;
 SELECT encode(sha256(convert_to(public.mcp_erp(empresa,'crear','{"preparar":false}')->>'token','UTF8')),'hex') INTO lectura;
 FOREACH n IN ARRAY ARRAY[2,3,6] LOOP
   SET LOCAL ROLE postgres;
   PERFORM set_config('request.jwt.claims','{}',true);
   linea:=gen_random_uuid(); documento:=gen_random_uuid(); ignorado:=gen_random_uuid();
   dia:=public.fecha_negocio_mx()-n; total:=0;
   FOR i IN 1..n LOOP
     factura:=gen_random_uuid(); pago:=gen_random_uuid(); apunte:=gen_random_uuid();
     monto:=i*100+0.01; total:=total+monto;
     INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,subtotal,iva,total,moneda,
         metodo_pago,fecha_emision,fecha_vencimiento,estado)
       VALUES(factura,empresa,cliente,'Laboratorio','QA-'||n||'-'||i,monto,0,monto,'MXN','PPD',dia-1,dia+30,'Borrador');
     INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
       VALUES(factura,empresa,'Prueba',1,monto,monto,'MXN');
     UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=factura;
     INSERT INTO public.pagos_factura(id,organization_id,factura_id,fecha_pago,monto,moneda,tipo_cambio,
       monto_aplicado_factura,forma_pago,cuenta_bancaria_id,referencia)
       VALUES(pago,empresa,factura,dia,monto,'MXN',1,monto,'03',cuenta,'REFERENCIA PRIVADA');
     INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,
       referencia,abono,pago_factura_id,origen) VALUES(apunte,empresa,cuenta,dia,'qa-'||pago,'Cobro de prueba',
       'REFERENCIA PRIVADA',monto,pago,'sistema');
     UPDATE public.pagos_factura SET estado_rep='Timbrado',serie_rep='P',folio_rep=n*10+i,uuid_rep=gen_random_uuid()::text,
       timbrado_rep_en=now() WHERE id=pago;
   END LOOP;
   INSERT INTO public.bbva_movimientos(id,organization_id,cuenta_bancaria_id,fecha,hash_dedupe,concepto,
     referencia,abono,estado_conciliacion,motivo_ignorar)
     VALUES(ignorado,empresa,cuenta,dia,ignorado::text,'Ignorado de prueba','REF',total,'Ignorado','Motivo interno');
   INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(cuenta,documento::text,'ABC','qa.pdf',actor);
   INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
     VALUES(documento,empresa,cuenta,documento::text,'MXN',dia,dia,'prueba','AAA010101AAA',sha256(convert_to('clave-sintetica','UTF8')),1,1);
   INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
     archivo,huella,ocurrencia,autor,origen)
     VALUES(linea,empresa,cuenta,'MXN',dia,'REF','Abono',total,'qa.pdf',linea::text,1,actor,documento::text);
   INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
     VALUES(documento,1,'manual','verified',jsonb_build_object('opening',0,'closing',total,'credits',total,
       'debits',0,'creditCount',1,'debitCount',0,'lines',jsonb_build_array(jsonb_build_object(
       'id',linea,'date',dia,'amount',total))),actor,now());
   SELECT jsonb_agg(jsonb_build_object('linea',linea,'movimiento',m.id,'importe',m.abono,'motivo','Revisión controlada',
       'version',m.xmin::text,'versionLinea',public.banco_version_linea(e),'versionSaldo',public.banco_version_saldo(m,0))
       ORDER BY m.id DESC)
     INTO reparto FROM public.bbva_movimientos m JOIN public.banco_evidencias e ON e.id=linea
     WHERE m.cuenta_bancaria_id=cuenta AND m.fecha=dia AND m.id<>ignorado;
   SELECT jsonb_build_object('modo','remesa','solicitud',gen_random_uuid(),'partidas',reparto) INTO pago_directo;
   consulta:=jsonb_build_object('cuenta',cuenta,'statementId',documento,'linea',linea,'version',1,'posibilidades',true);
   editable:=jsonb_build_object('versionLinea',reparto#>>'{0,versionLinea}','version',1,'motivo','Cotejo de prueba',
     'archivo',encode(convert_to('%PDF-1.7 ficha controlada %%EOF','UTF8'),'base64'),'partidas',reparto);
   mcp:=(consulta-'linea'-'posibilidades')||jsonb_build_object('accion','vinculos','modo','remesa','clave',gen_random_uuid(),
     'motivo','Verificar reparto','partidas',(SELECT jsonb_agg(j-ARRAY['version','versionLinea','versionSaldo','motivo'])
       FROM jsonb_array_elements(reparto) j));
   saldo:=public.saldo_cuenta_bancaria(cuenta);
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claims',sesion,true);
   datos:=public.banco_operar(cuenta,'revisar',jsonb_build_object('inicio',dia,'fin',dia));
   IF NOT EXISTS(SELECT FROM jsonb_array_elements(datos->'movimientos') j WHERE j->>'id'=ignorado::text
      AND j->>'estadoConciliacion'='Ignorado' AND j->>'elegible'='false' AND j->>'motivoIgnorar'='Motivo interno')
     THEN RAISE EXCEPTION 'No expone el motivo del ignorado al usuario financiero'; END IF;
   BEGIN
     PERFORM public.banco_operar(cuenta,'confirmar',pago_directo);
     RAISE EXCEPTION 'La vía genérica aceptó la remesa sin aviso';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_AVISO' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.banco_operar(cuenta,'confirmar',pago_directo||jsonb_build_object('partidas',
       jsonb_build_array(jsonb_build_object('linea',linea,'movimiento',ignorado,'importe',total,'motivo','Error'))));
     RAISE EXCEPTION 'Se confirmó un ignorado';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_IGNORADO' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.banco_expediente_cobro(linea,'confirmar',pago_directo);
     RAISE EXCEPTION 'La vía especializada aceptó la remesa sin aviso';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.banco_operar(cuenta,'confirmar',jsonb_set(pago_directo,'{partidas}',
       jsonb_build_array(reparto->0,reparto->0)));
     RAISE EXCEPTION 'Aceptó un vínculo repetido en la solicitud inicial';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_SOLICITUD' THEN RAISE; END IF; END;
   -- Un parcial aislado es válido. Ni reutilizar su ID ni iniciar otra
   -- solicitud permite agregar un segundo cobro sin aviso. Con n=2 ese
   -- segundo cobro salda exactamente el depósito.
   BEGIN
     PERFORM public.banco_operar(cuenta,'confirmar',pago_directo||jsonb_build_object('partidas',jsonb_build_array(reparto->0)));
     BEGIN
       PERFORM public.banco_operar(cuenta,'confirmar',pago_directo);
       RAISE EXCEPTION 'Amplió la solicitud parcial con el mismo identificador';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_SOLICITUD' THEN RAISE; END IF; END;
     PERFORM public.banco_operar(cuenta,'confirmar',pago_directo||jsonb_build_object('solicitud',gen_random_uuid(),
       'partidas',jsonb_build_array(reparto->1)));
     RAISE EXCEPTION 'Se eludió el aviso al fraccionar la remesa';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_AVISO' THEN RAISE; END IF; END;
   SET LOCAL ROLE service_role;
   PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
   datos:=public.mcp_servicio(lectura,'consultar',consulta||'{"vista":"detalle_bancario"}');
   opcion:=datos->'posibilidades';
   IF opcion IS DISTINCT FROM (public.mcp_servicio(lectura,'consultar',consulta||
       jsonb_build_object('inicio',dia,'fin',dia))->'posibilidades')
     OR datos#>'{renglones,0,candidatos}' IS DISTINCT FROM '[]'::jsonb
     OR opcion#>>'{aclaraciones,0,motivoElegibilidad}' IS DISTINCT FROM 'ignorado'
     OR opcion#>>'{grupos,0,estadoAviso}' IS DISTINCT FROM 'faltante'
     OR jsonb_array_length(opcion#>'{grupos,0,partidas}') IS DISTINCT FROM n
     OR opcion#>>'{grupos,0,partidas,0,documentos,0,folioRep}' NOT LIKE 'P%'
     OR opcion::text LIKE '%REFERENCIA PRIVADA%' OR opcion::text LIKE '%Motivo interno%'
     THEN RAISE EXCEPTION 'Candidatos incoherentes para %: %',n,opcion; END IF;
   BEGIN
     PERFORM public.mcp_servicio(hash,'consultar',consulta||'{"vista":"detalle_bancario","version":2}');
     RAISE EXCEPTION 'Leyó otra versión';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_VERSION' THEN RAISE; END IF; END;
   BEGIN
     PERFORM public.mcp_servicio(hash,'consultar',consulta||jsonb_build_object('vista','detalle_bancario','cuenta',gen_random_uuid()));
     RAISE EXCEPTION 'Leyó una cuenta ajena';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   BEGIN
     PERFORM public.mcp_servicio(hash,'preparar',mcp);
     RAISE EXCEPTION 'MCP aceptó la remesa sin aviso';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_AVISO' THEN RAISE; END IF; END;
   SET LOCAL ROLE postgres;
   IF EXISTS(SELECT FROM public.banco_aplicaciones a WHERE a.evidencia_id=linea)
      OR EXISTS(SELECT FROM public.mcp_solicitudes s WHERE s.datos->>'clave'=mcp->>'clave')
      THEN RAISE EXCEPTION 'Se guardaron partidas parciales'; END IF;
   SET LOCAL ROLE authenticated;
   PERFORM set_config('request.jwt.claims',sesion,true);
   PERFORM public.banco_expediente_cobro(linea,'guardar',editable);
   aviso:=(public.banco_expediente_cobro(linea,'consultar','{}')#>>'{historial,0,id}')::uuid;
   BEGIN
     PERFORM public.banco_operar(cuenta,'confirmar',pago_directo||jsonb_build_object('avisoId',gen_random_uuid()));
     RAISE EXCEPTION 'Aceptó otro aviso';
   EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_AVISO' THEN RAISE; END IF; END;
   IF n=3 THEN
     intento:=pago_directo||jsonb_build_object('avisoId',aviso);
     BEGIN
       PERFORM public.banco_operar(cuenta,'confirmar',jsonb_set(intento,'{partidas,2,versionSaldo}','"cambio"'));
       RAISE EXCEPTION 'Aceptó un saldo desactualizado';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_REVISAR' THEN RAISE; END IF; END;
     PERFORM public.banco_expediente_cobro(linea,'confirmar',intento);
     PERFORM public.banco_expediente_cobro(linea,'confirmar',intento);
     -- El orden no importa, pero sólo la misma solicitud completa es un
     -- reintento. Una fila repetida no sustituye a la que falta.
     PERFORM public.banco_operar(cuenta,'confirmar',jsonb_set(intento,'{partidas}',
       jsonb_build_array(reparto->2,reparto->1,reparto->0)));
     FOR prueba IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
       reparto-2,
       jsonb_set(reparto,'{2}',reparto->0),
       reparto||jsonb_build_array(reparto->0),
       jsonb_set(reparto,'{0,motivo}','"Otro motivo"'),
       jsonb_set(reparto,'{0,importe}','0.01')
     )) LOOP
       BEGIN
         PERFORM public.banco_operar(cuenta,'confirmar',jsonb_set(intento,'{partidas}',prueba));
         RAISE EXCEPTION 'Devolvió éxito para una solicitud distinta';
       EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'LC_BANCO_SOLICITUD' THEN RAISE; END IF; END;
     END LOOP;
   ELSE
     SET LOCAL ROLE service_role;
     PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
     opcion:=public.mcp_servicio(lectura,'consultar',consulta||'{"vista":"detalle_bancario"}')->'posibilidades';
     propuesta:=public.mcp_servicio(hash,'preparar',mcp);
     IF opcion#>>'{grupos,0,avisoId}' IS DISTINCT FROM aviso::text
       OR propuesta#>>'{resumen,avisoId}' IS DISTINCT FROM aviso::text
       OR propuesta#>>'{resumen,versionAviso}' IS DISTINCT FROM '1'
       OR (propuesta#>>'{resumen,remanenteRemesa}')::numeric IS DISTINCT FROM 0
       OR propuesta IS DISTINCT FROM public.mcp_servicio(hash,'preparar',mcp)
       THEN RAISE EXCEPTION 'Preparación sin versión del aviso o sin idempotencia'; END IF;
     peticion:=jsonb_build_object('id',propuesta->>'id','version',propuesta->>'version','cuenta',cuenta,'motivo','Revisado');
     SET LOCAL ROLE authenticated;
     PERFORM set_config('request.jwt.claims',sesion,true);
     BEGIN
       PERFORM public.banco_expediente_cobro(linea,'guardar',editable||'{"motivo":"Nueva evidencia"}');
       PERFORM public.mcp_erp(empresa,'aprobar',peticion);
       RAISE EXCEPTION 'Confirmó la versión anterior del aviso';
     EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
     prueba:=public.mcp_erp(empresa,'aprobar',peticion);
     IF prueba IS DISTINCT FROM public.mcp_erp(empresa,'detalle',peticion)
       OR prueba IS DISTINCT FROM public.mcp_erp(empresa,'aprobar',peticion)
       OR jsonb_array_length(prueba#>'{acuse,vinculos}') IS DISTINCT FROM n
       OR prueba#>>'{acuse,vinculos,0,documentos,0,folio}' IS NULL
       OR prueba#>>'{acuse,vinculos,0,avisoId}' IS DISTINCT FROM aviso::text
       THEN RAISE EXCEPTION 'No recuperó un único acuse documental'; END IF;
     SET LOCAL ROLE service_role;
     PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
     IF public.mcp_servicio(hash,'estado',jsonb_build_object('id',propuesta->>'id'))->'acuse'
        IS DISTINCT FROM prueba->'acuse' THEN RAISE EXCEPTION 'Estado y acuse no coinciden'; END IF;
   END IF;
   SET LOCAL ROLE postgres;
   IF (SELECT count(*) FROM public.banco_aplicaciones WHERE evidencia_id=linea)<>n
     OR public.saldo_cuenta_bancaria(cuenta) IS DISTINCT FROM saldo
     OR EXISTS(SELECT FROM public.lp_connections c WHERE c.org=empresa AND c.state<>'paused')
     THEN RAISE EXCEPTION 'Registro duplicado, saldo o pausa alterados'; END IF;
 END LOOP;
END $prueba$;
ROLLBACK;
