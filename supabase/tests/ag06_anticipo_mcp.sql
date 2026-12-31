-- Sólo en el laboratorio aislado. El cierre de la transacción descarta las organizaciones de prueba.
BEGIN;
SET LOCAL ROLE postgres;

-- Fallo sintético en la segunda aplicación para comprobar la atomicidad del reparto.
CREATE FUNCTION pg_temp.anticipo_falla_segunda() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.anticipo_id IS NOT NULL AND current_setting('prueba.anticipo',true)='fallar'
    AND EXISTS(SELECT FROM public.anticipos_aplicaciones a WHERE a.anticipo_id=NEW.anticipo_id)
 THEN RAISE EXCEPTION 'FALLO_SEGUNDA'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER ensayo_ag06_segunda BEFORE INSERT ON public.anticipos_aplicaciones
 FOR EACH ROW EXECUTE FUNCTION pg_temp.anticipo_falla_segunda();

CREATE FUNCTION pg_temp.ensayo_anticipo(variante text) RETURNS void LANGUAGE plpgsql AS $prueba$
DECLARE
 empresa uuid:=gen_random_uuid(); actor uuid:=gen_random_uuid(); proveedor uuid:=gen_random_uuid(); cliente uuid:=gen_random_uuid();
 cuenta uuid:=gen_random_uuid(); linea uuid:=gen_random_uuid(); documento uuid:=gen_random_uuid(); categoria uuid:=gen_random_uuid();
 embarque uuid:=gen_random_uuid(); uno uuid:=gen_random_uuid(); dos uuid:=gen_random_uuid(); huella text:=encode(sha256(convert_to(actor::text,'UTF8')),'hex');
 dia date:=public.fecha_negocio_mx()-24; sesion text:=jsonb_build_object('sub',actor,'role','authenticated')::text;
 datos jsonb; pm jsonb; solicitud uuid; ficha jsonb; acuse jsonb; p jsonb; cambio jsonb; anticipo public.anticipos_proveedor;
 mov public.bbva_movimientos; vinculo uuid; importe numeric:=385; inicial numeric:=5000;
BEGIN
 IF has_function_privilege('authenticated','mcp_privado.anticipo_aplicar(public.mcp_solicitudes)','EXECUTE')
    OR has_function_privilege('service_role','mcp_privado.anticipo_aplicar(public.mcp_solicitudes)','EXECUTE')
 THEN RAISE EXCEPTION 'El registro interno no debe exponerse a los clientes'; END IF;
 INSERT INTO public.organizations(id,nombre) VALUES(empresa,'Anticipos QA');
 INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,remote_suspended,suspended)
   VALUES(empresa,'AAA010101AAA',dia-90,'paused',true,'prueba','sintetica',false,false);
 INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
 INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(empresa,actor,'tesorero');
 INSERT INTO public.user_roles(user_id,role) VALUES(actor,'tesorero') ON CONFLICT DO NOTHING;
 INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
   VALUES(cuenta,empresa,'Cuenta prueba','BBVA','USD',inicial,dia-40);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(cliente,empresa,'Cliente QA','qa@example.test');
 INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor)
   VALUES(proveedor,empresa,'Naviera QA','Logistico','Naviera','Extranjero');
 INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(categoria,empresa,'Transporte');
 INSERT INTO public.embarques(id,organization_id,expediente,cliente_id,modo,tipo,estado,bl_master,bl_house,contenedor)
   VALUES(embarque,empresa,'ELIMP92295',cliente,'Marítimo','Importación','En Tránsito','QA-M1','QA-H1','QA-C1');
 INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,proveedor_nombre,categoria_presupuesto_id,
   folio_interno,folio_proveedor,fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,embarque_id,
   estado,estado_aprobacion,tipo_cambio_usd)
 VALUES(uno,empresa,proveedor,'Naviera QA',categoria,'FP-QA2201','QA-2201',dia+3,dia+45,'USD',360,0,360,embarque,'Vigente','aprobada',17),
       (dos,empresa,proveedor,'Naviera QA',categoria,'FP-QA2202','QA-2202',dia+3,dia+45,'USD',25,0,25,embarque,'Vigente','aprobada',17);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
   VALUES(cuenta,linea::text,convert_to('Estado de prueba','UTF8'),'prueba.pdf',actor);
 INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,saldo,
   archivo,huella,ocurrencia,autor,origen)
   VALUES(linea,empresa,cuenta,'USD',dia,'REF-ANTICIPO','Transferencia',-importe,inicial-importe,
     'prueba.pdf',linea::text,1,actor,linea::text);
 INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
   VALUES(documento,empresa,cuenta,linea::text,'USD',dia,dia,'prueba','AAA010101AAA',sha256(convert_to('prueba','UTF8')),1,1);
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
   VALUES(documento,1,'manual','verified',jsonb_build_object('opening',inicial,'closing',inicial-importe,'credits',0,'debits',importe,
   'creditCount',0,'debitCount',1,'lines',jsonb_build_array(jsonb_build_object('id',linea,'date',dia,'amount',-importe))),actor,now());
 INSERT INTO public.mcp_accesos(org,persona,perfil,huella,preparar,vence)
   VALUES(empresa,actor,public._mcp_perfil(empresa,actor),huella,true,now()+interval '1 hour');
 datos:=jsonb_build_object('accion','anticipo_proveedor','clave',gen_random_uuid(),'linea',linea,'cuenta',cuenta,
   'statementId',documento,'version',1,'tipoCambio',17,'proveedor',proveedor,'embarque',embarque,
   'motivo','Comprobación del anticipo anterior al despacho','soporte','Orden de aplicación de prueba',
   'aplicaciones',jsonb_build_array(jsonb_build_object('factura',uno,'importe',360,'fechaAplicacion',dia+3),
                                     jsonb_build_object('factura',dos,'importe',25,'fechaAplicacion',dia+5)));
 PERFORM set_config('request.jwt.claims',sesion,true);
 IF variante IN ('existente','vinculado') THEN
   anticipo:=public.registrar_anticipo_proveedor(proveedor,importe,'USD',dia,17,'Transferencia','REF-ANTICIPO',
     cuenta,'Anticipo de prueba',embarque,gen_random_uuid());
   datos:=datos||jsonb_build_object('anticipo',anticipo.id);
   IF variante='vinculado' THEN
     SELECT * INTO STRICT mov FROM public.bbva_movimientos b WHERE b.anticipo_proveedor_id=anticipo.id;
     PERFORM public.banco_operar(cuenta,'confirmar',jsonb_build_object('solicitud',gen_random_uuid(),
       'partidas',jsonb_build_array(jsonb_build_object('linea',linea,'movimiento',mov.id,
         'importe',importe,'motivo','Anticipo identificado en el estado de cuenta de prueba',
         'versionLinea',(SELECT public.banco_version_linea(e) FROM public.banco_evidencias e WHERE e.id=linea),
         'version',(SELECT b.xmin::text FROM public.bbva_movimientos b WHERE b.id=mov.id),
         'versionSaldo',public.banco_version_saldo(mov,0)))));
     SELECT b.id INTO STRICT vinculo FROM public.banco_aplicaciones b WHERE b.evidencia_id=linea AND b.movimiento_id=mov.id;
   END IF;
 END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 FOR cambio IN SELECT value FROM jsonb_array_elements(jsonb_build_array(
   datos-'tipoCambio',datos||jsonb_build_object('soporte','x'),datos||jsonb_build_object('proveedor',gen_random_uuid()),
   datos||jsonb_build_object('embarque',gen_random_uuid()),datos||jsonb_build_object('version',3),
   jsonb_set(datos,'{aplicaciones,0,fechaAplicacion}',to_jsonb(dia+1)),
   jsonb_set(datos,'{aplicaciones,1,importe}','24'),jsonb_set(datos,'{aplicaciones,0,factura}',to_jsonb(dos))
 )) LOOP
   BEGIN
     PERFORM public.mcp_servicio(huella,'preparar',cambio);
     RAISE EXCEPTION 'Aceptó una aplicación incompatible';
   EXCEPTION WHEN OTHERS THEN
     IF SQLERRM NOT IN ('MCP_DATOS','MCP_FACTURA','MCP_VERSION','MCP_IMPORTE') THEN RAISE; END IF;
   END;
 END LOOP;
 IF variante IN ('sin_saldo','manual') THEN
   SET LOCAL ROLE postgres;
   INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,referencia,cargo,hash_dedupe)
   VALUES(empresa,cuenta,dia,'Movimiento de prueba','QA-SIN-VINCULO',
     CASE WHEN variante='sin_saldo' THEN inicial ELSE importe END,gen_random_uuid()::text);
   SET LOCAL ROLE service_role;
   BEGIN
     PERFORM public.mcp_servicio(huella,'preparar',datos);
     RAISE EXCEPTION 'Aceptó un posible duplicado o un sobregiro';
   EXCEPTION WHEN OTHERS THEN
     IF SQLERRM IS DISTINCT FROM (CASE WHEN variante='sin_saldo' THEN 'LC_CUENTA_SALDO_INSUFICIENTE' ELSE 'MCP_EXISTENTE' END)
     THEN RAISE; END IF;
   END;
   SET LOCAL ROLE postgres;
   RETURN;
 END IF;
 pm:=public.mcp_servicio(huella,'preparar',datos);
 IF pm IS DISTINCT FROM public.mcp_servicio(huella,'preparar',datos) OR pm#>>'{resumen,accion}' IS DISTINCT FROM 'anticipo_proveedor'
    OR pm->'resumen' ?| ARRAY['referencia','motivo','soporte','tercero','aplicaciones'] THEN RAISE EXCEPTION 'Propuesta insegura'; END IF;
 solicitud:=(pm->>'id')::uuid;
 BEGIN
   PERFORM public.mcp_servicio(huella,'preparar',datos||jsonb_build_object('clave',gen_random_uuid()));
   RAISE EXCEPTION 'Preparó dos solicitudes para el mismo cargo';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_EXISTENTE' THEN RAISE; END IF; END;
 PERFORM set_config('request.jwt.claims',sesion,true);
 SET LOCAL ROLE authenticated;
 ficha:=public.ag06_propuesta(solicitud,'detalle');
 IF ficha->>'estado' IS DISTINCT FROM 'pendiente' OR jsonb_array_length(ficha#>'{resumen,aplicaciones}')<>2 THEN RAISE EXCEPTION 'Detalle incorrecto'; END IF;
 BEGIN
   PERFORM public.mcp_erp(empresa,'aprobar',jsonb_build_object('cuenta',cuenta,'id',solicitud,'version',pm->>'version'));
   RAISE EXCEPTION 'Aprobó fuera de AG06';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.ag06_propuesta(solicitud,'aprobar','otra-version');
   RAISE EXCEPTION 'Ignora la versión';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 IF EXISTS(SELECT FROM public.pagos_proveedor p WHERE p.organization_id=empresa) THEN RAISE EXCEPTION 'Preparar generó pagos'; END IF;
 IF variante='revertir' THEN
   PERFORM set_config('prueba.anticipo','fallar',true);
   SET LOCAL ROLE authenticated;
   BEGIN
     PERFORM public.ag06_propuesta(solicitud,'aprobar',pm->>'version');
     RAISE EXCEPTION 'Fallo sintético no detectado';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'FALLO_SEGUNDA' THEN RAISE; END IF; END;
   SET LOCAL ROLE postgres;
   PERFORM set_config('prueba.anticipo','',true);
   IF EXISTS(SELECT FROM public.pagos_proveedor t WHERE t.organization_id=empresa)
     OR EXISTS(SELECT FROM public.anticipos_proveedor a WHERE a.organization_id=empresa)
     OR EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.organization_id=empresa)
     OR EXISTS(SELECT FROM public.banco_aplicaciones v WHERE v.evidencia_id=linea)
     OR EXISTS(SELECT FROM public.mcp_solicitudes s WHERE s.id=solicitud AND s.acuse IS NOT NULL)
   THEN RAISE EXCEPTION 'Se guardó una parte de la operación'; END IF;
   RETURN;
 END IF;
 IF variante='revocada' THEN
   UPDATE public.mcp_accesos SET revocado=clock_timestamp() WHERE org=empresa;
   SET LOCAL ROLE authenticated;
   BEGIN
     PERFORM public.ag06_propuesta(solicitud,'aprobar',pm->>'version');
     RAISE EXCEPTION 'Ignoró la revocación';
   EXCEPTION WHEN insufficient_privilege THEN NULL; END;
   SET LOCAL ROLE postgres;
   RETURN;
 END IF;
 IF variante='rechazada' THEN
   SET LOCAL ROLE authenticated;
   PERFORM public.ag06_propuesta(solicitud,'rechazar',pm->>'version');
   SET LOCAL ROLE postgres;
   IF EXISTS(SELECT FROM public.bbva_movimientos b WHERE b.organization_id=empresa) THEN RAISE EXCEPTION 'El rechazo registró un cargo'; END IF;
   RETURN;
 END IF;
 IF variante='pausa' THEN
   UPDATE public.lp_connections SET state='active' WHERE org=empresa;
   SET LOCAL ROLE authenticated;
   BEGIN
     PERFORM public.ag06_propuesta(solicitud,'aprobar',pm->>'version');
     RAISE EXCEPTION 'Aprobó sin pausa';
   EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_PAUSA' THEN RAISE; END IF; END;
   SET LOCAL ROLE postgres;
   RETURN;
 END IF;
 SET LOCAL ROLE authenticated;
 acuse:=public.ag06_propuesta(solicitud,'aprobar',pm->>'version');
 IF acuse IS DISTINCT FROM public.ag06_propuesta(solicitud,'aprobar',pm->>'version')
    OR (anticipo.id IS NOT NULL AND anticipo.id IS DISTINCT FROM (acuse->>'anticipo')::uuid)
    OR (vinculo IS NOT NULL AND vinculo IS DISTINCT FROM (acuse->>'vinculo')::uuid)
 THEN RAISE EXCEPTION 'Acuse no idempotente'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 SET LOCAL ROLE service_role;
 p:=public.mcp_servicio(huella,'estado',jsonb_build_object('id',solicitud));
 IF p#>'{acuse,resultado}' IS DISTINCT FROM acuse OR p->'acuse' ?| ARRAY['autor','responsable']
 THEN RAISE EXCEPTION 'El seguimiento no coincide con el acuse'; END IF;
 SET LOCAL ROLE postgres;
 IF public.saldo_cuenta_bancaria(cuenta)<>inicial-importe
    OR (SELECT count(*) FROM public.bbva_movimientos b WHERE b.organization_id=empresa)<>1
    OR (SELECT count(*) FROM public.banco_aplicaciones b WHERE b.evidencia_id=linea)<>1
    OR (SELECT count(*) FROM public.pagos_proveedor p1 WHERE p1.organization_id=empresa AND p1.es_anticipo_aplicado)<>2
    OR (SELECT count(*) FROM public.anticipos_proveedor a WHERE a.organization_id=empresa)<>1
    OR (SELECT count(*) FROM public.v_proveedor_facturas_saldo v WHERE v.organization_id=empresa AND v.saldo=0)<>2
 THEN RAISE EXCEPTION 'El reparto de un cargo no corresponde a dos compras'; END IF;
END $prueba$;

SELECT pg_temp.ensayo_anticipo('nuevo');
SELECT pg_temp.ensayo_anticipo('existente');
SELECT pg_temp.ensayo_anticipo('vinculado');
SELECT pg_temp.ensayo_anticipo('rechazada');
SELECT pg_temp.ensayo_anticipo('pausa');
SELECT pg_temp.ensayo_anticipo('revocada');
SELECT pg_temp.ensayo_anticipo('manual');
SELECT pg_temp.ensayo_anticipo('sin_saldo');
SELECT pg_temp.ensayo_anticipo('revertir');
ROLLBACK;
