-- Pruebas aisladas de corrección de pagos de proveedor.
BEGIN;
SET LOCAL ROLE postgres;
INSERT INTO public.organizations (id, nombre)
VALUES ('aa290000-0000-4000-8000-000000000001', 'Regio Forwarding QA');
INSERT INTO auth.users (id, email, raw_user_meta_data)
VALUES ('aa290000-0000-4000-8000-000000000002', 'corregir-qa@example.test', '{"skip_auto_org":true}');
INSERT INTO public.organization_members (organization_id, user_id, role)
VALUES ('aa290000-0000-4000-8000-000000000001', 'aa290000-0000-4000-8000-000000000002', 'contador');
INSERT INTO public.cuentas_bancarias (id, organization_id, alias, banco, moneda,
  saldo_inicial, fecha_saldo_inicial, activa)
VALUES ('aa290000-0000-4000-8000-000000000006', 'aa290000-0000-4000-8000-000000000001',
        'Pagos QA MXN', 'BBVA', 'MXN', 1500, public.fecha_negocio_mx() - 15, true);
INSERT INTO public.organizations (id,nombre) VALUES ('aa290000-0000-4000-8000-000000000020','Otro laboratorio');
INSERT INTO public.cuentas_bancarias (id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES
('aa290000-0000-4000-8000-000000000007','aa290000-0000-4000-8000-000000000001','Segunda','Otra','MXN',1000,public.fecha_negocio_mx()-6),
('aa290000-0000-4000-8000-000000000008','aa290000-0000-4000-8000-000000000001','Posterior','Otra','MXN',0,public.fecha_negocio_mx()),
('aa290000-0000-4000-8000-000000000009','aa290000-0000-4000-8000-000000000001','Dólares','Otra','USD',0,public.fecha_negocio_mx()-1),
('aa290000-0000-4000-8000-000000000010','aa290000-0000-4000-8000-000000000020','Ajena','Otra','MXN',0,public.fecha_negocio_mx()-1);
INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027)
 VALUES('aa290000-0000-4000-8000-000000000001','AAA010101AAA',public.fecha_negocio_mx()-20,'paused',true);
SELECT set_config('request.jwt.claims','{"sub":"aa290000-0000-4000-8000-000000000002","role":"authenticated"}',true);
DO $datos$
DECLARE org uuid:='aa290000-0000-4000-8000-000000000001'; cuenta uuid:='aa290000-0000-4000-8000-000000000007';
 proveedor uuid; cat uuid; factura uuid; estado uuid; hoy date:=public.fecha_negocio_mx();
BEGIN
 INSERT INTO public.presupuesto_categorias (organization_id,nombre,orden,activa,tipo_contable)
 VALUES(org,'Administración QA',1,true,'Administracion') RETURNING id INTO cat;
 INSERT INTO public.proveedores (organization_id,nombre,categoria,tipo)
 VALUES(org,'Operadora del Pacífico','Logistico','Naviera') RETURNING id INTO proveedor;
 INSERT INTO public.proveedor_facturas(organization_id,proveedor_id,folio_proveedor,categoria_presupuesto_id,
   subtotal,iva,total,moneda,fecha_emision,estado,estado_aprobacion)
 VALUES(org,proveedor,'QA-PAGO',cat,1000,0,1000,'MXN',hoy-18,'Vigente','aprobada') RETURNING id INTO factura;
 PERFORM set_config('test.factura',factura::text,true);
 INSERT INTO public.banco_originales(cuenta_id,digest,contenido,archivo,autor)
 VALUES(cuenta,'demo','demo'::bytea,'muestra.pdf',auth.uid());
 INSERT INTO public.banco_estados(organization_id,cuenta_id,digest,moneda,desde,hasta,destino,rfc,enlace)
 VALUES(org,cuenta,'demo','MXN',hoy-12,hoy,'lab','AAA010101AAA','demo'::bytea) RETURNING id INTO estado;
 INSERT INTO public.banco_versiones(estado_id,version,origen,estado,autor)
 VALUES(estado,1,'manual','verified',auth.uid());
 INSERT INTO public.banco_evidencias(organization_id,cuenta_id,moneda,fecha,referencia,concepto,importe,
   archivo,huella,ocurrencia,autor,origen)
 SELECT org,cuenta,'MXN',hoy-d,'QA-SPEI-'||d,'Pago de prueba',-300,'muestra.pdf','lab'||d,1,auth.uid(),'demo'
 FROM generate_series(2,4) d;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,autor,detalle)
 SELECT id,'Costo','Invoice extranjera',false,auth.uid(),'Comprobante QA' FROM public.banco_evidencias
 WHERE organization_id=org AND fecha=hoy-3;
END $datos$;
SET LOCAL ROLE authenticated;
DO $test$
DECLARE a uuid:='aa290000-0000-4000-8000-000000000006'; b uuid:='aa290000-0000-4000-8000-000000000007';
 c uuid; destino uuid; r jsonb; d date:=public.fecha_negocio_mx()-3; v text; motivo text:='Verificado con SPEI de laboratorio';
BEGIN
 r:=public.registrar_pago_proveedor_atomico(current_setting('test.factura')::uuid,d,300,'MXN','Transferencia','QA',a);
 c:=(r->>'pago_id')::uuid;
 PERFORM set_config('test.pago',c::text,true);
 PERFORM set_config('test.movimiento',r->>'movimiento_id',true);
 BEGIN
  PERFORM public.actualizar_pago_proveedor_atomico(c,d,300,'MXN',NULL,'Transferencia','QA',b);
  RAISE EXCEPTION 'Edición anterior sustituyó un cargo';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM NOT LIKE 'LC_PAGO_CORRECCION_BANCARIA%' THEN RAISE; END IF; END;
 FOREACH destino IN ARRAY ARRAY['aa290000-0000-4000-8000-000000000009'::uuid,'aa290000-0000-4000-8000-000000000010'::uuid] LOOP
  BEGIN
   PERFORM public.banco_corregir_pago_proveedor(c,destino,d,NULL,NULL);
   RAISE EXCEPTION 'Aceptó otra moneda o empresa';
  EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_CUENTA' THEN RAISE; END IF; END;
 END LOOP;
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,a,d-13,NULL,NULL);
  RAISE EXCEPTION 'Aceptó fecha anterior al inicio del auxiliar';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_APERTURA' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,b,d-2,NULL,NULL);
  RAISE EXCEPTION 'Aceptó fecha sin soporte';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_SOPORTE' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,b,d+1,NULL,NULL);
  RAISE EXCEPTION 'Aceptó evidencia sin clasificar';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_CLASIFICACION' THEN RAISE; END IF; END;
 SET LOCAL ROLE postgres;
 INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,autor,detalle)
 SELECT id,'Gasto','CFDI',false,auth.uid(),'Comprobante QA' FROM public.banco_evidencias
 WHERE organization_id='aa290000-0000-4000-8000-000000000001' AND fecha IN (d+1,d-1);
 SET LOCAL ROLE authenticated;
 v:=public.banco_corregir_pago_proveedor(c,b,d,NULL,NULL)->>'version';
 IF v IS NULL OR public.saldo_cuenta_bancaria(a)<>1200 OR public.saldo_cuenta_bancaria(b)<>1000
   THEN RAISE EXCEPTION 'Vista previa con efectos'; END IF;
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,b,d+1,v,motivo);
  RAISE EXCEPTION 'La versión no distingue fechas';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_VERSION' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,b,d,v,'');
  RAISE EXCEPTION 'Aceptó motivo vacío';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_MOTIVO' THEN RAISE; END IF; END;
 r:=public.banco_corregir_pago_proveedor(c,b,d,v,motivo);
 IF r->>'estado'<>'registrado' OR public.saldo_cuenta_bancaria(a)<>1500 OR public.saldo_cuenta_bancaria(b)<>700
   OR public.banco_corregir_pago_proveedor(c,b,d,v,motivo)->>'estado'<>'sin_cambios'
   THEN RAISE EXCEPTION 'No se preservaron los saldos'; END IF;
END $test$;
SET LOCAL ROLE postgres;
DO $test$
DECLARE a uuid:='aa290000-0000-4000-8000-000000000006'; b uuid:='aa290000-0000-4000-8000-000000000007';
 org uuid:='aa290000-0000-4000-8000-000000000001'; c uuid:=current_setting('test.pago')::uuid; d date:=public.fecha_negocio_mx()-3;
BEGIN
 IF public.lp_bank_at(org,a,d)<>1500 OR public.lp_bank_at(org,b,d)<>700 OR
   (SELECT count(*) FROM public.bbva_movimientos WHERE pago_proveedor_id=c)<>1 OR NOT EXISTS(
    SELECT FROM public.bbva_movimientos WHERE pago_proveedor_id=c AND id=current_setting('test.movimiento')::uuid
    AND cuenta_bancaria_id=b AND deleted_at IS NULL) OR
    (SELECT count(*) FROM public.bitacora_actividad WHERE accion='corregir_pago_proveedor' AND entidad_id=c)<>1
    THEN RAISE EXCEPTION 'Duplicidad en el corte, cambio de identidad o rastro perdido'; END IF;
END $test$;
CREATE FUNCTION pg_temp.esperar_bloqueo(codigo text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
 PERFORM public.banco_corregir_pago_proveedor(current_setting('test.pago')::uuid,
   'aa290000-0000-4000-8000-000000000007',public.fecha_negocio_mx()-2,NULL,NULL);
 RAISE EXCEPTION 'Faltó bloqueo %',codigo;
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>codigo THEN RAISE; END IF;
END $$;
SAVEPOINT bloqueo;
INSERT INTO public.banco_revision(evidencia_id,naturaleza,soporte,aclaracion,autor,detalle)
 SELECT id,'Traspaso','Orden bancaria',true,auth.uid(),'Comprobante QA' FROM public.banco_evidencias
 WHERE organization_id='aa290000-0000-4000-8000-000000000001' AND fecha=public.fecha_negocio_mx()-2;
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_CLASIFICACION');
ROLLBACK TO bloqueo;
-- Aunque el saldo actual y el del día original lo permiten, adelantar el pago sobregiraría un día.
INSERT INTO public.bbva_movimientos(organization_id,cuenta_bancaria_id,fecha,concepto,cargo,abono,hash_dedupe,importado_por)
 SELECT 'aa290000-0000-4000-8000-000000000001','aa290000-0000-4000-8000-000000000007',public.fecha_negocio_mx()-dia,
   'Movimiento temporal',cargo,abono,'manual-qa-'||dia,auth.uid() FROM (VALUES(5,800,0),(3,0,850)) v(dia,cargo,abono);
SET LOCAL ROLE authenticated;
DO $adelanto$ BEGIN
 PERFORM public.banco_corregir_pago_proveedor(current_setting('test.pago')::uuid,
   'aa290000-0000-4000-8000-000000000007',public.fecha_negocio_mx()-4,NULL,NULL);
 RAISE EXCEPTION 'Permitió sobregiro intermedio';
EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_PAGO_SALDO' THEN RAISE; END IF;
END $adelanto$;
ROLLBACK TO bloqueo;
INSERT INTO public.user_roles(user_id,role) VALUES (auth.uid(),'contador') ON CONFLICT DO NOTHING;
SET LOCAL ROLE authenticated;
DO $directo$
BEGIN
 BEGIN
  UPDATE public.pagos_proveedor SET fecha_pago=fecha_pago+1 WHERE id=current_setting('test.pago')::uuid;
  RAISE EXCEPTION 'Faltó el bloqueo de escritura directa de pago';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'LC_PAGO_CORRECCION_BANCARIA' THEN RAISE; END IF; END;
 BEGIN
  UPDATE public.bbva_movimientos SET fecha=fecha+1 WHERE id=current_setting('test.movimiento')::uuid;
  RAISE EXCEPTION 'Faltó el bloqueo de escritura directa de apunte';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'LC_PAGO_CORRECCION_BANCARIA' THEN RAISE; END IF; END;
END $directo$;
ROLLBACK TO bloqueo;
UPDATE public.organization_members SET role='auxiliar_contable' WHERE user_id=auth.uid();
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_PERMISO');
ROLLBACK TO bloqueo;
UPDATE public.lp_connections SET state='active' WHERE org='aa290000-0000-4000-8000-000000000001';
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_PAUSA');
ROLLBACK TO bloqueo;
INSERT INTO public.configuracion(organization_id,categoria,clave,valor)
 VALUES('aa290000-0000-4000-8000-000000000001','contabilidad','cierre_periodo_fecha',to_jsonb(public.fecha_negocio_mx()-3));
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_CERRADO');
ROLLBACK TO bloqueo;
INSERT INTO public.banco_aplicaciones(evidencia_id,movimiento_id,importe,motivo,autor,solicitud)
 SELECT id,current_setting('test.movimiento')::uuid,300,'Cotejo QA',auth.uid(),gen_random_uuid()
 FROM public.banco_evidencias WHERE organization_id='aa290000-0000-4000-8000-000000000001'
   AND fecha=public.fecha_negocio_mx()-3;
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_VINCULO');
ROLLBACK TO bloqueo;
UPDATE public.lp_outbox SET attempts=1 WHERE kind='payment' AND source=current_setting('test.pago');
SET LOCAL ROLE authenticated;
SELECT pg_temp.esperar_bloqueo('LC_PAGO_ENVIADO');
ROLLBACK TO bloqueo;
CREATE FUNCTION pg_temp.sin_rastro() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.accion='corregir_pago_proveedor' THEN RAISE EXCEPTION 'FALLO_SIMULADO'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER rastro_error BEFORE INSERT ON public.bitacora_actividad
 FOR EACH ROW EXECUTE FUNCTION pg_temp.sin_rastro();
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c uuid:=current_setting('test.pago')::uuid; b uuid:='aa290000-0000-4000-8000-000000000007';
 d date:=public.fecha_negocio_mx()-2; v text;
BEGIN
 v:=public.banco_corregir_pago_proveedor(c,b,d,NULL,NULL)->>'version';
 BEGIN
  PERFORM public.banco_corregir_pago_proveedor(c,b,d,v,'Prueba de fallo en rastro');
  RAISE EXCEPTION 'El fallo de rastro debe abortar';
 EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'FALLO_SIMULADO' THEN RAISE; END IF; END;
 IF NOT EXISTS(SELECT FROM public.pagos_proveedor WHERE id=c AND fecha_pago=d-1)
    OR NOT EXISTS(SELECT FROM public.bbva_movimientos WHERE pago_proveedor_id=c AND fecha=d-1)
   THEN RAISE EXCEPTION 'La operación dejó cambios parciales'; END IF;
END $test$;
ROLLBACK TO bloqueo;
UPDATE public.organization_members SET role='tesorero' WHERE user_id=auth.uid();
SET LOCAL ROLE authenticated;
DO $test$
DECLARE c uuid:=current_setting('test.pago')::uuid; b uuid:='aa290000-0000-4000-8000-000000000007';
 d date:=public.fecha_negocio_mx()-2; v text;
BEGIN
 v:=public.banco_corregir_pago_proveedor(c,b,d,NULL,NULL)->>'version';
 PERFORM public.banco_corregir_pago_proveedor(c,b,d,v,'Fecha verificada contra la orden del laboratorio');
END $test$;
SET LOCAL ROLE postgres;
DO $test$
DECLARE b uuid:='aa290000-0000-4000-8000-000000000007'; org uuid:='aa290000-0000-4000-8000-000000000001';
 d date:=public.fecha_negocio_mx()-2;
BEGIN
 IF public.lp_bank_at(org,b,d-1)<>1000 OR public.lp_bank_at(org,b,d)<>700 OR public.saldo_cuenta_bancaria(b)<>700
   OR NOT EXISTS (SELECT FROM public.bbva_movimientos WHERE id=current_setting('test.movimiento')::uuid AND fecha=d)
   OR NOT EXISTS (SELECT FROM public.pagos_proveedor WHERE id=current_setting('test.pago')::uuid AND fecha_pago=d)
   THEN RAISE EXCEPTION 'El cambio de fecha duplicó o perdió un cargo'; END IF;
END $test$;
RESET ROLE;
SELECT 'OK 0229';
ROLLBACK;
