-- Pruebas aisladas de corrección del banco del cobro.
BEGIN;
SET LOCAL ROLE postgres;
INSERT INTO public.organizations (id, nombre)
VALUES ('aa280000-0000-4000-8000-000000000001', 'Regio Forwarding QA');
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('aa280000-0000-4000-8000-000000000002', 'corregir-qa@example.test', '{"skip_auto_org":true}');
INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES ('aa280000-0000-4000-8000-000000000001', 'aa280000-0000-4000-8000-000000000002', 'contador');
INSERT INTO public.clientes (id, organization_id, nombre, email)
VALUES ('aa280000-0000-4000-8000-000000000003', 'aa280000-0000-4000-8000-000000000001',
        'Refacciones Industriales Regiomontanas', 'compras@example.test');
INSERT INTO public.facturas (id, organization_id, cliente_id, cliente_nombre, numero,
  subtotal, iva, total, moneda, metodo_pago, fecha_emision, fecha_vencimiento, estado)
VALUES ('aa280000-0000-4000-8000-000000000004', 'aa280000-0000-4000-8000-000000000001',
  'aa280000-0000-4000-8000-000000000003', 'Refacciones Industriales Regiomontanas', 'QA-COBRO-1',
  1000, 0, 1000, 'MXN', 'PPD', public.fecha_negocio_mx() - 1, public.fecha_negocio_mx() + 30, 'Borrador');
INSERT INTO public.conceptos_factura (factura_id, organization_id, descripcion, cantidad, precio_unitario, total, moneda)
VALUES ('aa280000-0000-4000-8000-000000000004', 'aa280000-0000-4000-8000-000000000001',
        'Coordinación logística Ningbo–Manzanillo', 1, 1000, 1000, 'MXN');
UPDATE public.facturas SET estado = 'Emitida', uuid_fiscal = 'aa280000-0000-4000-8000-000000000005'
WHERE id = 'aa280000-0000-4000-8000-000000000004';
INSERT INTO public.cuentas_bancarias (id, organization_id, alias, banco, moneda,
  saldo_inicial, fecha_saldo_inicial, activa)
VALUES ('aa280000-0000-4000-8000-000000000006', 'aa280000-0000-4000-8000-000000000001',
        'Cobros QA MXN', 'BBVA', 'MXN', 0, public.fecha_negocio_mx() - 30, true);
INSERT INTO public.organizations (id,nombre) VALUES ('aa280000-0000-4000-8000-000000000020','Otro laboratorio');
INSERT INTO public.cuentas_bancarias (id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES
('aa280000-0000-4000-8000-000000000007','aa280000-0000-4000-8000-000000000001','Segunda','Otra','MXN',0,public.fecha_negocio_mx()-1),
('aa280000-0000-4000-8000-000000000008','aa280000-0000-4000-8000-000000000001','Posterior','Otra','MXN',0,public.fecha_negocio_mx()),
('aa280000-0000-4000-8000-000000000009','aa280000-0000-4000-8000-000000000001','Dólares','Otra','USD',0,public.fecha_negocio_mx()-1),
('aa280000-0000-4000-8000-000000000010','aa280000-0000-4000-8000-000000000020','Ajena','Otra','MXN',0,public.fecha_negocio_mx()-1);
INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
 VALUES('aa280000-0000-4000-8000-000000000001','AAA010101AAA',public.fecha_negocio_mx()-20,'paused',true);
SELECT set_config('request.jwt.claims','{"sub":"aa280000-0000-4000-8000-000000000002","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c uuid; m uuid; a uuid:='aa280000-0000-4000-8000-000000000006'; b uuid:='aa280000-0000-4000-8000-000000000007';
 destino uuid; propuesta jsonb; r jsonb; motivo text:='Verificado contra el estado del laboratorio';
BEGIN
  c:=(public.registrar_pago_factura_atomico('aa280000-0000-4000-8000-000000000004',
    public.fecha_negocio_mx()-1,100,'MXN',1,100,'03','QA-SPEI','',0,NULL,gen_random_uuid())->>'pago_id')::uuid;
  PERFORM set_config('test.cobro',c::text,true);
  -- Un solo resumen cubre 66 filas. La previsualización no cambia el cobro.
  DECLARE
    lab_org uuid:='aa280000-0000-4000-8000-000000000001';
    lab_actor uuid:='aa280000-0000-4000-8000-000000000002';
    lab_date date:=public.fecha_negocio_mx()-1;
    state_ uuid:=gen_random_uuid(); row_ uuid:=gen_random_uuid(); query_ jsonb; data_ jsonb;
  BEGIN
    SET LOCAL ROLE postgres;
    UPDATE public.lp_connections SET company='prueba',credential='clave-sintetica' WHERE org=lab_org;
    INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor) VALUES(a,'qa66','ABC','qa.pdf',lab_actor);
    INSERT INTO public.banco_estados(id,organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace,version,entregada)
      VALUES(state_,lab_org,a,'qa66','MXN',lab_date,lab_date,'prueba','AAA010101AAA',sha256(convert_to('clave-sintetica','UTF8')),1,1);
    INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
      archivo,huella,ocurrencia,autor,origen)
      SELECT CASE WHEN i=1 THEN row_ ELSE gen_random_uuid() END,lab_org,a,'MXN',lab_date,'QA-'||i,'Abono',
        CASE WHEN i=1 THEN 100 ELSE 1 END,'qa.pdf','mov-'||i,1,lab_actor,'qa66' FROM generate_series(1,66) i;
    INSERT INTO public.banco_versiones(estado_id,version,origen,estado,lectura,autor,acuse)
      SELECT state_,1,'manual','verified',jsonb_build_object('opening',0,'closing',165,'credits',165,
        'debits',0,'creditCount',66,'debitCount',0,'lines',jsonb_agg(jsonb_build_object(
        'id',banco.id,'date',banco.fecha,'amount',banco.importe) ORDER BY banco.id)),lab_actor,now()
      FROM public.banco_evidencias banco WHERE banco.cuenta_id=a AND banco.origen='qa66';
    query_:=jsonb_build_object('cuenta',a,'version',1,'statementId',state_,'vista','resumen_bancario');
    data_:=public._mcp_consulta(lab_org,query_);
    IF jsonb_array_length(data_->'renglones') IS DISTINCT FROM 66 OR data_->>'siguienteCursor' IS NOT NULL
      THEN RAISE EXCEPTION 'No devolvió las 66 filas'; END IF;
    data_:=public._mcp_consulta(lab_org,query_||jsonb_build_object('vista','correccion_cobro','pago',c,'linea',row_));
    IF data_->>'estado' IS DISTINCT FROM 'vista_previa' OR data_->>'cuenta' IS DISTINCT FROM a::text
      OR (SELECT cuenta_bancaria_id FROM public.pagos_factura WHERE id=c) IS NOT NULL
      THEN RAISE EXCEPTION 'La corrección debe esperar a Tesorería'; END IF;
    RAISE EXCEPTION 'fin de previsualización' USING ERRCODE='QA066';
  EXCEPTION WHEN SQLSTATE 'QA066' THEN NULL;
  END;

  FOREACH destino IN ARRAY ARRAY['aa280000-0000-4000-8000-000000000008','aa280000-0000-4000-8000-000000000009',
    'aa280000-0000-4000-8000-000000000010']::uuid[] LOOP
    BEGIN
      PERFORM public.banco_corregir_cobro(c,destino,NULL,NULL);
      RAISE EXCEPTION 'Apertura, moneda o empresa no protegidas';
    EXCEPTION WHEN OTHERS THEN
      IF SQLERRM<>(CASE WHEN destino::text LIKE '%008' THEN 'LC_COBRO_APERTURA' ELSE 'LC_COBRO_DESTINO' END) THEN RAISE; END IF;
    END;
  END LOOP;
  propuesta:=public.banco_corregir_cobro(c,a,NULL,NULL);
  IF propuesta->>'estado'<>'propuesta' OR EXISTS(SELECT FROM public.bbva_movimientos WHERE pago_factura_id=c)
    THEN RAISE EXCEPTION 'Propuesta con efectos'; END IF;
  BEGIN
    PERFORM public.banco_corregir_cobro(c,b,propuesta->>'version',motivo);
    RAISE EXCEPTION 'Cambio de destino sin nueva autorización';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COBRO_VERSION' THEN RAISE; END IF; END;
  BEGIN
    PERFORM public.banco_corregir_cobro(c,a,propuesta->>'version','');
    RAISE EXCEPTION 'Se aceptó sin soporte';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COBRO_MOTIVO' THEN RAISE; END IF; END;
  r:=public.banco_corregir_cobro(c,a,propuesta->>'version',motivo);
  m:=(r->>'movimiento')::uuid;
  IF r->>'estado'<>'registrado' OR m IS NULL THEN RAISE EXCEPTION 'Alta sin apunte'; END IF;
  propuesta:=public.banco_corregir_cobro(c,b,NULL,NULL);
  r:=public.banco_corregir_cobro(c,b,propuesta->>'version',motivo);
  IF (r->>'movimiento')::uuid IS DISTINCT FROM m THEN RAISE EXCEPTION 'Cambio de identidad'; END IF;
  r:=public.banco_corregir_cobro(c,b,propuesta->>'version',motivo);
  IF r->>'estado'<>'sin_cambios' OR public.saldo_cuenta_bancaria(a)<>0 OR public.saldo_cuenta_bancaria(b)<>100
     OR NOT EXISTS (SELECT FROM public.pagos_factura WHERE id=c AND cuenta_bancaria_id=b AND monto=100)
     OR (SELECT count(*) FROM public.bbva_movimientos WHERE pago_factura_id=c)<>1
     THEN RAISE EXCEPTION 'Doble efecto'; END IF;
END $test$;
RESET ROLE;
DO $test$
DECLARE c uuid:=current_setting('test.cobro')::uuid; o uuid:='aa280000-0000-4000-8000-000000000001';
BEGIN
 IF (SELECT count(*) FROM public.bitacora_actividad WHERE entidad_id=c AND accion='corregir_cuenta_cobro'
   AND detalles->>'perfil'='contador' AND detalles->>'motivo' IS NOT NULL)<>2
   OR public.lp_bank_at(o,'aa280000-0000-4000-8000-000000000006',public.fecha_negocio_mx()-1)<>0
   OR public.lp_bank_at(o,'aa280000-0000-4000-8000-000000000007',public.fecha_negocio_mx()-1)<>100
   THEN RAISE EXCEPTION 'Falta rastro o el cierre histórico difiere'; END IF;
END $test$;
-- La cuenta del cobro puede corregirse sin modificar ni reexpedir el REP.
SET LOCAL ROLE postgres;
UPDATE public.pagos_factura SET uuid_rep='aa280000-0000-4000-8000-000000000099', estado_rep='Timbrado'
  WHERE id=current_setting('test.cobro')::uuid;
CREATE FUNCTION pg_temp.bloquear_rastro() RETURNS trigger LANGUAGE plpgsql AS $rastro$
BEGIN
  IF NEW.accion='corregir_cuenta_cobro' THEN RAISE EXCEPTION 'FALLO_SIMULADO'; END IF;
  RETURN NEW;
END $rastro$;
CREATE TRIGGER rastro_error BEFORE INSERT ON public.bitacora_actividad
 FOR EACH ROW EXECUTE FUNCTION pg_temp.bloquear_rastro();
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c uuid:=current_setting('test.cobro')::uuid; a uuid:='aa280000-0000-4000-8000-000000000006'; v text;
BEGIN
 v:=public.banco_corregir_cobro(c,a,NULL,NULL)->>'version';
 BEGIN
  PERFORM public.banco_corregir_cobro(c,a,v,'Prueba de fallo en rastro');
  RAISE EXCEPTION 'El fallo de rastro debe abortar';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'FALLO_SIMULADO' THEN RAISE; END IF; END;
 IF public.saldo_cuenta_bancaria(a)<>0 OR NOT EXISTS(SELECT FROM public.pagos_factura
   WHERE id=c AND cuenta_bancaria_id='aa280000-0000-4000-8000-000000000007' AND estado_rep='Timbrado')
   THEN RAISE EXCEPTION 'La operación dejó cambios parciales'; END IF;
END $test$;
SET LOCAL ROLE postgres;
DROP TRIGGER rastro_error ON public.bitacora_actividad;
UPDATE public.organization_members SET role='tesorero' WHERE user_id='aa280000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c uuid:=current_setting('test.cobro')::uuid; a uuid:='aa280000-0000-4000-8000-000000000006'; v text;
BEGIN
 v:=public.banco_corregir_cobro(c,a,NULL,NULL)->>'version';
 PERFORM public.banco_corregir_cobro(c,a,v,'Banco verificado por Tesorería');
 IF NOT EXISTS(SELECT FROM public.pagos_factura WHERE id=c AND cuenta_bancaria_id=a
   AND uuid_rep='aa280000-0000-4000-8000-000000000099' AND estado_rep='Timbrado')
   THEN RAISE EXCEPTION 'REP alterado'; END IF;
END $test$;
SET LOCAL ROLE postgres;
UPDATE public.organization_members SET role='auxiliar_contable' WHERE user_id='aa280000-0000-4000-8000-000000000002';
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 PERFORM public.banco_corregir_cobro(current_setting('test.cobro')::uuid,'aa280000-0000-4000-8000-000000000007',NULL,NULL);
 RAISE EXCEPTION 'Auxiliar con acceso';
EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'LC_COBRO_PERMISO' THEN RAISE; END IF; END $test$;
RESET ROLE;
-- Un vínculo activo impide cambiar el banco aun con un usuario autorizado.
SET LOCAL ROLE postgres;
UPDATE public.organization_members SET role='contador' WHERE user_id='aa280000-0000-4000-8000-000000000002';
INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES('aa280000-0000-4000-8000-000000000006','prueba','laboratorio'::bytea,'muestra.csv',auth.uid());
INSERT INTO public.banco_evidencias(id,organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
  saldo,archivo,huella,ocurrencia,autor,origen)
 VALUES('aa280000-0000-4000-8000-000000000030','aa280000-0000-4000-8000-000000000001',
 'aa280000-0000-4000-8000-000000000006','MXN',public.fecha_negocio_mx()-1,'QA-SPEI','Cobro de prueba',100,
  100,'muestra.csv','prueba',1,auth.uid(),'prueba');
INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
 SELECT 'aa280000-0000-4000-8000-000000000030',id,100,'Referencia del laboratorio',auth.uid(),gen_random_uuid()
 FROM public.bbva_movimientos WHERE pago_factura_id=current_setting('test.cobro')::uuid;
SET LOCAL ROLE authenticated;
DO $test$ BEGIN
 PERFORM public.banco_corregir_cobro(current_setting('test.cobro')::uuid,'aa280000-0000-4000-8000-000000000007',NULL,NULL);
 RAISE EXCEPTION 'Se permitió un cobro ya cotejado';
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_COBRO_VINCULO' THEN RAISE; END IF; END $test$;
RESET ROLE;
-- Sustituir el comprobante no cancela la operación, ni siquiera si llega
-- una notificación de cancelación del documento original mientras esperamos.
SET LOCAL ROLE postgres;
UPDATE public.facturas SET ambiente='sandbox' WHERE id='aa280000-0000-4000-8000-000000000004';
UPDATE public.pagos_factura SET ambiente='sandbox',facturapi_rep_id='original',rep_xml_backup_path='anterior.xml'
 WHERE id=current_setting('test.cobro')::uuid;
-- Propuesta fiscal independiente del buzón de movimientos. Nunca modifica pagos.
INSERT INTO public.user_roles(user_id,role) VALUES('aa280000-0000-4000-8000-000000000002','contador') ON CONFLICT DO NOTHING;
UPDATE public.lp_connections SET company='empresa',credential='simulada',suspended=false,remote_suspended=false
 WHERE org='aa280000-0000-4000-8000-000000000001';
INSERT INTO public.facturapi_credenciales(organization_id,facturapi_org_id) VALUES('aa280000-0000-4000-8000-000000000001','org-qa')
 ON CONFLICT(organization_id) DO UPDATE SET facturapi_org_id='org-qa';
UPDATE public.pagos_factura SET rep_xml_backup_path=organization_id||'/rep/'||uuid_rep||'.xml'
 WHERE id=current_setting('test.cobro')::uuid;
UPDATE public.bbva_movimientos SET estado_conciliacion='Conciliado',conciliado_por=auth.uid(),conciliado_at=now()
 WHERE pago_factura_id=current_setting('test.cobro')::uuid;
DO $test$
DECLARE p public.pagos_factura; k text; lectura text; args jsonb; v jsonb; d jsonb; id_ uuid; a uuid;
BEGIN
 SELECT * INTO STRICT p FROM public.pagos_factura WHERE id=current_setting('test.cobro')::uuid;
 IF has_table_privilege('authenticated','public.mcp_propuestas_rep','SELECT,INSERT,UPDATE,DELETE')
 OR has_table_privilege('service_role','public.mcp_propuestas_rep','INSERT')
 OR has_function_privilege('authenticated','public.mcp_validar_propuesta_rep(uuid,uuid,uuid,uuid,text)','EXECUTE')
 OR has_function_privilege('service_role','public._mcp_rep_fuente(uuid,uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Permisos de propuesta'; END IF;
 SET LOCAL ROLE authenticated;
 v:=public.mcp_erp(p.organization_id,'crear','{"preparar":true}');
 a:=(v->>'id')::uuid;
 k:=encode(sha256(convert_to(v->>'token','UTF8')),'hex');
 lectura:=encode(sha256(convert_to(public.mcp_erp(p.organization_id,'crear','{"preparar":false}')->>'token','UTF8')),'hex');
 RESET ROLE;
 args:=jsonb_build_object('vista','rep_fuente','original',p.uuid_rep,'cuenta',p.cuenta_bancaria_id);
 v:=public.mcp_servicio(lectura,'consultar',args);
 IF v#>>'{pago,id}' IS DISTINCT FROM p.id::text OR v->>'conciliado' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Sin origen'; END IF;
 BEGIN
  PERFORM public.mcp_servicio(k,'consultar',args||'{"cuenta":"aa280000-0000-4000-8000-000000000010"}');
  RAISE EXCEPTION 'Aceptó cuenta ajena';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REP_ORIGEN' THEN RAISE; END IF; END;
 d:=(args-'vista')||jsonb_build_object('accion','proponer_rep','clave',gen_random_uuid(),'revision',repeat('f',64),
   'versionBanco',v->>'versionBanco','actualizado',p.updated_at,'pago',p.id);
 BEGIN
   PERFORM public.mcp_servicio(lectura,'preparar',d); RAISE EXCEPTION 'La lectura preparó';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',d||jsonb_build_object('versionBanco',repeat('0',64))); RAISE EXCEPTION 'Aceptó otra evidencia';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 v:=public.mcp_servicio(k,'preparar',d);
 id_:=(v->>'solicitud')::uuid;
 IF id_ IS NULL OR v->>'estadoPropuesta' IS DISTINCT FROM 'pendiente'
   OR public.mcp_servicio(k,'preparar',d)->>'solicitud' IS DISTINCT FROM id_::text
   OR NOT public.mcp_validar_propuesta_rep(id_,p.organization_id,p.id,p.uuid_rep::uuid,repeat('f',64))
   OR public.mcp_validar_propuesta_rep(id_,p.organization_id,p.id,p.uuid_rep::uuid,repeat('b',64))
   OR (SELECT count(*) FROM public.mcp_propuestas_rep WHERE pago_id=p.id)<>1
   OR EXISTS(SELECT FROM public.sustituciones_rep WHERE pago_id=p.id)
   OR NOT EXISTS(SELECT FROM public.pagos_factura x WHERE x.id=p.id AND to_jsonb(x)=to_jsonb(p))
   THEN RAISE EXCEPTION 'Propuesta o idempotencia'; END IF;
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',d||jsonb_build_object('revision',repeat('1',64))); RAISE EXCEPTION 'Clave reciclada';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_CLAVE' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_servicio(k,'preparar',d||jsonb_build_object('clave',gen_random_uuid())); RAISE EXCEPTION 'Propuesta duplicada';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REP_ACTIVO' THEN RAISE; END IF; END;
 BEGIN
   PERFORM public.mcp_servicio(lectura,'consultar',args||jsonb_build_object('vista','rep_estado','solicitud',id_)); RAISE EXCEPTION 'Propuesta ajena';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REP_ORIGEN' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.mcp_accesos SET revocado=now() WHERE id=a;
   IF public.mcp_validar_propuesta_rep(id_,p.organization_id,p.id,p.uuid_rep::uuid,repeat('f',64))
     THEN RAISE EXCEPTION 'Aprobación revocada'; END IF;
   RAISE EXCEPTION USING ERRCODE='QA046';
 EXCEPTION WHEN SQLSTATE 'QA046' THEN NULL; END;
 BEGIN
   UPDATE public.mcp_propuestas_rep SET vence=clock_timestamp()-interval '1 second' WHERE id=id_;
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,revision,actor,propuesta_mcp)
   VALUES(p.organization_id,p.id,p.updated_at,p.uuid_rep::uuid,'original',p.rep_xml_backup_path,repeat('f',64),auth.uid(),id_);
   RAISE EXCEPTION 'Se reservó una propuesta vencida';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'MCP_REP_VERSION' THEN RAISE; END IF; END;
 PERFORM set_config('test.propuesta',id_::text,true);
 PERFORM set_config('test.consulta',k,true);
END $test$;
DO $test$
DECLARE c uuid:=current_setting('test.cobro')::uuid; p public.pagos_factura; intento uuid;
  m jsonb; a jsonb; nuevo uuid:=gen_random_uuid(); autor uuid:='aa280000-0000-4000-8000-000000000002';
BEGIN
 IF has_table_privilege('authenticated','public.sustituciones_rep','INSERT') OR
   has_table_privilege('anon','public.sustituciones_rep','SELECT') THEN RAISE EXCEPTION 'Acceso de cliente'; END IF;
 SELECT * INTO STRICT p FROM public.pagos_factura WHERE id=c;
 SELECT to_jsonb(b),to_jsonb(v) INTO STRICT m,a FROM public.bbva_movimientos b JOIN public.banco_aplicaciones v
   ON b.id=v.movimiento_id WHERE b.pago_factura_id=c AND b.deleted_at IS NULL;
 SET LOCAL ROLE service_role;
 INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,revision,actor,propuesta_mcp)
 VALUES(p.organization_id,c,p.updated_at,p.uuid_rep::uuid,'original',p.rep_xml_backup_path,repeat('f',64),autor,current_setting('test.propuesta')::uuid) RETURNING id INTO intento;
 BEGIN
   INSERT INTO public.sustituciones_rep(organization_id,pago_id,version_pago,original,proveedor_original,respaldo_original,revision,actor)
   VALUES(p.organization_id,c,p.updated_at,p.uuid_rep::uuid,'original',p.rep_xml_backup_path,'qa',autor);
   RAISE EXCEPTION 'Solicitud duplicada';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   UPDATE public.sustituciones_rep SET fase='cancelando' WHERE id=intento;
   RAISE EXCEPTION 'Cancelación antes del sustituto';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.sustituciones_rep SET fase='emitido',proveedor_nuevo='sustituto',sustituto=nuevo,
  respaldo_nuevo='sustituto.xml',folio=2,serie='P',timbrado=now() WHERE id=intento;
 UPDATE public.sustituciones_rep SET fase='cancelando',cancela=autor,solicitado=now() WHERE id=intento;
 BEGIN
   UPDATE public.pagos_factura SET estado_rep='Cancelado',rep_cancellation_status='accepted' WHERE id=c;
   RAISE EXCEPTION 'Se permitió el reverso';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'LC_REP_SUSTITUCION_ACTIVA' THEN RAISE; END IF; END;
 BEGIN
   UPDATE public.sustituciones_rep SET fase='finalizada',cerrado=now() WHERE id=intento;
   RAISE EXCEPTION 'Falta acuse';
 EXCEPTION WHEN check_violation THEN NULL; END;
 UPDATE public.sustituciones_rep SET fase='finalizada',acuse='acuse.xml',cerrado=now() WHERE id=intento;
 RESET ROLE;
 IF NOT EXISTS (SELECT FROM public.pagos_factura x WHERE x.id=c AND x.uuid_rep::uuid=nuevo AND x.estado_rep='Timbrado'
    AND x.rep_cancelado_uuid=p.uuid_rep AND x.monto=p.monto AND x.monto_aplicado_factura=p.monto_aplicado_factura
    AND x.cuenta_bancaria_id=p.cuenta_bancaria_id AND x.deleted_at IS NULL)
    OR NOT EXISTS (SELECT FROM public.bbva_movimientos b JOIN public.banco_aplicaciones v ON b.id=v.movimiento_id
      WHERE b.pago_factura_id=c AND to_jsonb(b)=m AND to_jsonb(v)=a)
    OR public.saldo_cuenta_bancaria(p.cuenta_bancaria_id)<>100
    OR (SELECT count(*) FROM public.pagos_factura WHERE factura_id=p.factura_id)<>1
   THEN RAISE EXCEPTION 'Cambió el cobro o su aplicación'; END IF;
 IF NOT public.mcp_servicio(current_setting('test.consulta'),'consultar',jsonb_build_object('vista','rep_estado',
    'cuenta',p.cuenta_bancaria_id,'original',p.uuid_rep,'solicitud',current_setting('test.propuesta'))) @>
    jsonb_build_object('fase','finalizada','estadoPropuesta','utilizada','conciliado',true,'acuseArchivado',true,'sustituto',upper(nuevo::text))
   THEN RAISE EXCEPTION 'Seguimiento incompleto'; END IF;
END $test$;
SELECT 'OK 0228';
ROLLBACK;

-- Pruebas aisladas de corrección del banco del cobro.
BEGIN;
SET LOCAL ROLE postgres;
INSERT INTO public.organizations (id, nombre)
VALUES ('aa280000-0000-4000-8000-000000000001', 'Regio Forwarding QA');
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('aa280000-0000-4000-8000-000000000002', 'corregir-qa@example.test', '{"skip_auto_org":true}');
INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES ('aa280000-0000-4000-8000-000000000001', 'aa280000-0000-4000-8000-000000000002', 'contador');
INSERT INTO public.clientes (id, organization_id, nombre, email)
VALUES ('aa280000-0000-4000-8000-000000000003', 'aa280000-0000-4000-8000-000000000001',
        'Refacciones Industriales Regiomontanas', 'compras@example.test');
INSERT INTO public.facturas (id, organization_id, cliente_id, cliente_nombre, numero,
  subtotal, iva, total, moneda, metodo_pago, fecha_emision, fecha_vencimiento, estado)
VALUES ('aa280000-0000-4000-8000-000000000004', 'aa280000-0000-4000-8000-000000000001',
  'aa280000-0000-4000-8000-000000000003', 'Refacciones Industriales Regiomontanas', 'QA-COBRO-1',
  1000, 0, 1000, 'MXN', 'PPD', public.fecha_negocio_mx() - 1, public.fecha_negocio_mx() + 30, 'Borrador');
INSERT INTO public.conceptos_factura (factura_id, organization_id, descripcion, cantidad, precio_unitario, total, moneda)
VALUES ('aa280000-0000-4000-8000-000000000004', 'aa280000-0000-4000-8000-000000000001',
        'Coordinación logística Ningbo–Manzanillo', 1, 1000, 1000, 'MXN');
UPDATE public.facturas SET estado = 'Emitida', uuid_fiscal = 'aa280000-0000-4000-8000-000000000005'
WHERE id = 'aa280000-0000-4000-8000-000000000004';
INSERT INTO public.cuentas_bancarias (id, organization_id, alias, banco, moneda,
  saldo_inicial, fecha_saldo_inicial, activa)
VALUES ('aa280000-0000-4000-8000-000000000006', 'aa280000-0000-4000-8000-000000000001',
        'Cobros QA MXN', 'BBVA', 'MXN', 0, public.fecha_negocio_mx() - 30, true);
INSERT INTO public.organizations (id,nombre) VALUES ('aa280000-0000-4000-8000-000000000020','Otro laboratorio');
INSERT INTO public.cuentas_bancarias (id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES
('aa280000-0000-4000-8000-000000000007','aa280000-0000-4000-8000-000000000001','Segunda','Otra','MXN',0,public.fecha_negocio_mx()-1),
('aa280000-0000-4000-8000-000000000008','aa280000-0000-4000-8000-000000000001','Posterior','Otra','MXN',0,public.fecha_negocio_mx()),
('aa280000-0000-4000-8000-000000000009','aa280000-0000-4000-8000-000000000001','Dólares','Otra','USD',0,public.fecha_negocio_mx()-1),
('aa280000-0000-4000-8000-000000000010','aa280000-0000-4000-8000-000000000020','Ajena','Otra','MXN',0,public.fecha_negocio_mx()-1);
INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
 VALUES('aa280000-0000-4000-8000-000000000001','AAA010101AAA',public.fecha_negocio_mx()-20,'paused',true);
SELECT set_config('request.jwt.claims','{"sub":"aa280000-0000-4000-8000-000000000002","role":"authenticated"}',true);
SET LOCAL ROLE authenticated;
-- Dos facturas, una baja y un cobro individual. Solo datos ficticios.
SET LOCAL ROLE postgres;
INSERT INTO public.user_roles(user_id,role) VALUES('aa280000-0000-4000-8000-000000000002','contador') ON CONFLICT DO NOTHING;
UPDATE public.lp_connections SET company='empresa',credential='simulada',suspended=false,remote_suspended=false
 WHERE org='aa280000-0000-4000-8000-000000000001';
INSERT INTO public.facturas(id, organization_id, cliente_id, cliente_nombre, numero,subtotal,iva,total,moneda,metodo_pago,fecha_emision,fecha_vencimiento,estado)
 SELECT 'aa280000-0000-4000-8000-000000000051',organization_id,cliente_id,cliente_nombre,'QA-LOTE-2',
  subtotal,iva,total,moneda,metodo_pago,fecha_emision,fecha_vencimiento,'Borrador' FROM public.facturas WHERE id='aa280000-0000-4000-8000-000000000004';
INSERT INTO public.conceptos_factura(factura_id,organization_id,descripcion,cantidad,precio_unitario,total,moneda)
 VALUES ('aa280000-0000-4000-8000-000000000051','aa280000-0000-4000-8000-000000000001','Servicio de prueba',1,1000,1000,'MXN');
UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid() WHERE id='aa280000-0000-4000-8000-000000000051';
SET LOCAL ROLE authenticated;
DO $ag05$
DECLARE org_ uuid:='aa280000-0000-4000-8000-000000000001'; cuenta_ uuid:='aa280000-0000-4000-8000-000000000006';
 dia date:=public.fecha_negocio_mx()-1; f uuid:='aa280000-0000-4000-8000-000000000004'; lote uuid; p uuid; reemplazo uuid;
 v jsonb; k text; datos jsonb; solicitud jsonb; clave jsonb; acuse jsonb; msg text:='Cotejo de aplicaciones del laboratorio';
BEGIN
 v:=public.registrar_pago_cliente_lote(jsonb_build_object('cliente_id','aa280000-0000-4000-8000-000000000003',
   'fecha_pago',dia,'importe_recibido',350,'moneda','MXN','forma_pago','03','cuenta_bancaria_id',cuenta_,
   'request_id',gen_random_uuid(),'renglones',jsonb_build_array(jsonb_build_object('factura_id',f,'monto',100),
    jsonb_build_object('factura_id','aa280000-0000-4000-8000-000000000051','monto',250))));
 lote:=(v->>'lote_id')::uuid;
 SELECT id INTO STRICT p FROM public.pagos_factura WHERE lote_id=lote AND factura_id=f;
 PERFORM public.eliminar_pago_cliente(p,msg);
 v:=public.banco_revisar_lote(lote,NULL,NULL);
 IF v->>'bloqueo' IS DISTINCT FROM 'reemplazo' THEN RAISE EXCEPTION 'Debió bloquear la baja sin reemplazo %',v; END IF;
 reemplazo:=(public.registrar_pago_factura_atomico(f,dia,100,'MXN',1,100,'03','QA-IND','',0,cuenta_,gen_random_uuid())->>'pago_id')::uuid;
 v:=public.banco_revisar_lote(lote,NULL,NULL);
 IF v->>'bloqueo' IS NOT NULL OR NOT v @> '{"auxiliar":350,"vigente":250,"diferencia":100,"bajas":1}'
   OR public.saldo_cuenta_bancaria(cuenta_)<>450 THEN RAISE EXCEPTION 'Vista previa inesperada %',v; END IF;
 BEGIN
   PERFORM public.banco_revisar_lote(lote,repeat('0',64),msg); RAISE EXCEPTION 'Revisión caducada aceptada';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 IF NOT (public.estado_cuenta_bancario(cuenta_,dia,dia)->'movimientos') @> jsonb_build_array(jsonb_build_object('pago_factura_lote_id',lote))
   OR NOT (public.libro_pagos(dia,dia,org_)->'pagos') @> jsonb_build_array(jsonb_build_object('lote_id',lote,'cuenta_bancaria_id',cuenta_))
 THEN RAISE EXCEPTION 'El auxiliar o el filtro perdió el lote'; END IF;
 datos:=public.banco_operar(cuenta_,'revisar',jsonb_build_object('inicio',dia,'fin',dia));
 IF datos->'movimientos'<>'[]'::jsonb OR datos->'fechasLotePendiente' IS DISTINCT FROM jsonb_build_array(dia)
 THEN RAISE EXCEPTION 'Se ofrecieron candidatos duplicados %',datos; END IF;
 k:=encode(sha256(convert_to(public.mcp_erp(org_,'crear','{"preparar":true}')->>'token','UTF8')),'hex');
 SET LOCAL ROLE postgres;
 IF NOT public._lote_pendiente(org_,lote,NULL) OR NOT public._lote_pendiente(org_,NULL,reemplazo)
 OR has_function_privilege('authenticated','public._lote_revision(uuid,uuid)','EXECUTE')
 OR has_function_privilege('service_role','public.banco_revisar_lote(uuid,text,text)','EXECUTE')
 THEN RAISE EXCEPTION 'Faltan protecciones del lote'; END IF;
 datos:=jsonb_build_object('cuenta',cuenta_,'fecha',dia,'lote',lote);
 IF public.mcp_servicio(k,'consultar',datos||'{"vista":"lote_cobro"}') IS DISTINCT FROM v
 THEN RAISE EXCEPTION 'La vista no coincide con el MCP'; END IF;
 datos:=datos||jsonb_build_object('accion','corregir_lote','motivo',msg,'revision',v->>'revision','clave',gen_random_uuid());
 solicitud:=public.mcp_servicio(k,'preparar',datos);
 IF solicitud->>'id' IS NULL OR public.mcp_servicio(k,'preparar',datos) IS DISTINCT FROM solicitud
 THEN RAISE EXCEPTION 'Preparación no idempotente %',solicitud; END IF;
 clave:=jsonb_build_object('cuenta',cuenta_,'id',solicitud->>'id','version',solicitud->>'version','motivo',msg);
 BEGIN
   UPDATE public.pagos_factura SET notas='Revisión distinta' WHERE id=reemplazo;
   SET LOCAL ROLE authenticated;
   PERFORM public.mcp_erp(org_,'aprobar',clave); RAISE EXCEPTION 'Aceptó un reemplazo modificado';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'MCP_REVISAR' THEN RAISE; END IF; END;
 SET LOCAL ROLE authenticated;
 IF public.saldo_cuenta_bancaria(cuenta_)<>450 THEN RAISE EXCEPTION 'El MCP movió el saldo'; END IF;
 acuse:=public.mcp_erp(org_,'aprobar',clave);
 IF acuse#>>'{acuse,estado}' IS DISTINCT FROM 'registrada' OR public.saldo_cuenta_bancaria(cuenta_)<>350
   OR public.mcp_erp(org_,'aprobar',clave) IS DISTINCT FROM acuse
   OR public.banco_revisar_lote(lote,NULL,NULL)->>'bloqueo' IS DISTINCT FROM 'equilibrado'
 THEN RAISE EXCEPTION 'Ajuste incorrecto o repetido %',acuse; END IF;
 SET LOCAL ROLE postgres;
 IF (SELECT count(*) FROM public.pagos_factura WHERE lote_id=lote)<>2
 OR (SELECT count(*) FROM public.pagos_factura WHERE organization_id=org_ AND deleted_at IS NULL)<>2
 OR NOT EXISTS(SELECT FROM public.bitacora_actividad WHERE entidad_id=lote AND accion='corregir_lote_cobro')
 OR NOT EXISTS(SELECT FROM public.pagos_factura_lote WHERE id=lote AND monto_total=350)
 OR public._lote_pendiente(org_,NULL,reemplazo)
 THEN RAISE EXCEPTION 'Se perdió historial o quedó el bloqueo'; END IF;
END $ag05$;
ROLLBACK;
