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
SELECT 'OK 0228';
ROLLBACK;
