BEGIN;
-- PASO Preparar organización y actores de prueba
INSERT INTO organizations(id,nombre) VALUES('b1234500-0000-4000-8000-000000000001','COM local');
INSERT INTO auth.users(id,email) VALUES('b1234500-0000-4000-8000-000000000002','comercial@example.invalid'),('b1234500-0000-4000-8000-000000000003','gerencia@example.invalid');
INSERT INTO organization_members(organization_id,user_id,role) VALUES('b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000002','vendedor'),('b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000003','admin_org');
INSERT INTO user_roles(user_id,role) VALUES('b1234500-0000-4000-8000-000000000002','vendedor'),('b1234500-0000-4000-8000-000000000003','admin_org') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
INSERT INTO auth.users(id,email) VALUES('b1234500-0000-4000-8000-000000000010','coordinacion@example.invalid'),('b1234500-0000-4000-8000-000000000011','pricing@example.invalid');
INSERT INTO organization_members(organization_id,user_id,role) VALUES('b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000010','coordinador_logistico'),('b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000011','ejecutivo_pricing');
INSERT INTO user_roles(user_id,role) VALUES('b1234500-0000-4000-8000-000000000010','coordinador_logistico'),('b1234500-0000-4000-8000-000000000011','ejecutivo_pricing') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
INSERT INTO proveedores(id,organization_id,nombre,tipo) VALUES('b1234500-0000-4000-8000-000000000016','b1234500-0000-4000-8000-000000000001','Proveedor de prueba','Agente de Carga');
INSERT INTO costeo_agentes(id,organization_id,proveedor_id,nombre) VALUES('b1234500-0000-4000-8000-000000000015','b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000016','Transportista de prueba');
-- PASO Vendedor convierte empresa propia a prospecto con oportunidad
SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);
INSERT INTO crm_empresas(id,organization_id,nombre,created_by) VALUES('b1234500-0000-4000-8000-000000000014','b1234500-0000-4000-8000-000000000001','Cuenta de prueba','b1234500-0000-4000-8000-000000000002');
SELECT set_config('audit.op',crm_empresa_pasar_a_prospecto('b1234500-0000-4000-8000-000000000014')->>'oportunidad_id',true);
-- PASO Vendedor registra solicitud terrestre sobre la oportunidad que acaba de abrir
INSERT INTO crm_solicitudes_pricing(id,organization_id,oportunidad_id,solicitante_id,cliente,servicio,submodalidad,tipo_operacion,incoterm,sector_economico,imo,commodity,cantidad,estibable,peso,unidad_medida,dimensiones,origen,pol,destino,pod,tipo_unidad)
VALUES('b1234500-0000-4000-8000-000000000012','b1234500-0000-4000-8000-000000000001',current_setting('audit.op')::uuid,'b1234500-0000-4000-8000-000000000002','Cliente de prueba','Terrestre','FTL','Nacional','EXW','Automotriz',false,'Refacciones',1,true,'100','kg','100x100x100','México','Monterrey','México','Saltillo','Caja seca');
SELECT crm_enviar_solicitud_pricing('b1234500-0000-4000-8000-000000000012');
-- PASO Ejecutivo de Pricing registra tarifa de respuesta y contesta la misma solicitud
SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000011'::text,'role','authenticated')::text,true);
INSERT INTO costeo_tarifas(id,organization_id,modo,submodalidad,origen_ciudad,destino_ciudad,tipo_unidad,agente_id,flete_base,moneda,vigente_desde,vigente_hasta,solicitud_pricing_id) VALUES('b1234500-0000-4000-8000-000000000013','b1234500-0000-4000-8000-000000000001','Terrestre','FTL','Monterrey','Saltillo','Caja seca','b1234500-0000-4000-8000-000000000015',100,'MXN',fecha_negocio_mx()+2,fecha_negocio_mx()+9,'b1234500-0000-4000-8000-000000000012');
SELECT crm_responder_solicitud_pricing('b1234500-0000-4000-8000-000000000012');
-- PASO Vendedor prepara cotización con la tarifa del expediente
SET LOCAL ROLE authenticated; SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);
INSERT INTO cotizaciones(id,organization_id,es_prospecto,prospecto_empresa,estado,folio,modo,tipo,moneda,tarifa_id,conceptos_venta,peso_kg,subtotal,fecha_vigencia) VALUES('b1234500-0000-4000-8000-000000000017','b1234500-0000-4000-8000-000000000001',true,'Cuenta de prueba','Borrador','COM-PG-17','Terrestre','Nacional','MXN','b1234500-0000-4000-8000-000000000013','[{"descripcion":"Transporte","cantidad":1,"precio_unitario":150,"moneda":"MXN","total":150}]',100,150,current_date+5);
INSERT INTO cotizacion_costos(organization_id,cotizacion_id,concepto,moneda,cantidad,costo_unitario,precio_venta) VALUES('b1234500-0000-4000-8000-000000000001','b1234500-0000-4000-8000-000000000017','Transporte','MXN',1,100,0);

-- PASO COM-H11 una respuesta sin cotización aún aparece por cotizar
DO $$ BEGIN
  IF (SELECT public.estado_bandeja_pricing(s) FROM public.crm_solicitudes_pricing s
    WHERE id='b1234500-0000-4000-8000-000000000012') IS DISTINCT FROM 'respondida' THEN
    RAISE EXCEPTION 'COM-H11 estado inicial incorrecto';
  END IF;
END $$;
-- PASO Vendedor vincula la cotización de prospecto a la oportunidad por su RPC
SELECT set_config('audit.link',crm_vincular_cotizacion('b1234500-0000-4000-8000-000000000017','{"pricing_solicitud_id":"b1234500-0000-4000-8000-000000000012"}'::jsonb,NULL,current_setting('audit.op')::uuid)::text,true);
-- PASO COM-H14 el catálogo restaurado informa el cierre antes de crear otro documento
DO $$ BEGIN
  IF public.pricing_vinculo_cliente_disponible() THEN
    RAISE EXCEPTION 'El catálogo no está activado para el vínculo de cliente existente';
  END IF;
END $$;
-- PASO Administración convierte en cliente fiscal antes del envío
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
SELECT set_config('audit.conversion',convertir_prospecto_a_cliente_rpc('b1234500-0000-4000-8000-000000000017','{"nombre":"Cuenta de prueba","contacto":"Contacto sintético","email":"compras@example.invalid","telefono":"5555555555","rfc":"XAXX010101000","cp":"01000","regimen_fiscal":"601","uso_cfdi_default":"G03","forma_pago_default":"03","metodo_pago_default":"PUE"}'::jsonb)::text,true);
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);

-- PASO Vendedor solicita autorización por 150 MXN y 100 MXN de costo
SELECT set_config('audit.sol_aut',solicitar_autorizacion_cotizacion('b1234500-0000-4000-8000-000000000017')::text,true);
-- PASO Administración autoriza con tarifa futura
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
SELECT set_config('audit.aut',autorizar_cotizacion('b1234500-0000-4000-8000-000000000017','Aprobación del expediente sintético')::text,true);
-- PASO Vendedor envía y administración registra la aceptación
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);
UPDATE cotizaciones SET estado='Enviada' WHERE id='b1234500-0000-4000-8000-000000000017';
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
SAVEPOINT enviada;
SELECT aceptar_cotizacion_version('b1234500-0000-4000-8000-000000000017');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"b1234500-0000-4000-8000-000000000002"}',true);
-- Simulamos exclusivamente el día de negocio en esta transacción.
RESET ROLE;
CREATE OR REPLACE FUNCTION public.fecha_negocio_mx() RETURNS date LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT (now() AT TIME ZONE 'America/Mexico_City')::date+2;
$$;
SET LOCAL ROLE authenticated;
DO $$
DECLARE k uuid := 'b1234500-0000-4000-8000-000000000017';
BEGIN
  IF NOT EXISTS(SELECT 1 FROM cotizacion_estado_handover_programado(k) WHERE inicio=fecha_negocio_mx() AND pendiente) THEN
    RAISE EXCEPTION 'El pendiente desapareció al iniciar vigencia';
  END IF;
  PERFORM cotizacion_programar_handover_revisado(k,fecha_negocio_mx());
  BEGIN
    PERFORM cotizacion_programar_handover_revisado(k,fecha_negocio_mx()+1);
    RAISE EXCEPTION 'Se sobrescribió una fecha sin confirmar';
  EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_FECHA_HANDOVER_CAMBIO:%' THEN RAISE; END IF; END;
  PERFORM cotizacion_programar_handover_revisado(k,fecha_negocio_mx()+1,fecha_negocio_mx());
END $$;
DO $$
DECLARE actor uuid; k uuid := 'b1234500-0000-4000-8000-000000000017';
BEGIN
  FOREACH actor IN ARRAY ARRAY['b1234500-0000-4000-8000-000000000003','b1234500-0000-4000-8000-000000000010']::uuid[] LOOP
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
    BEGIN
      PERFORM public.crear_embarque_borrador_desde_cotizacion(k,'sin_cambios',NULL,NULL);
      RAISE EXCEPTION 'Embarque sin liberar';
    EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_HANDOVER_PENDIENTE:%' THEN RAISE; END IF; END;
  END LOOP;
END $$;
-- Borrador histórico previo a la corrección, sin permitir que se confirme.
SAVEPOINT historico;
RESET ROLE;
ALTER TABLE public.embarques DISABLE TRIGGER trg_embarque_tarifa_aun_no_vigente;
SET LOCAL ROLE authenticated;
SELECT set_config('audit.ship',public.crear_embarque_borrador_desde_cotizacion('b1234500-0000-4000-8000-000000000017','sin_cambios',NULL,NULL)::text,true);
RESET ROLE;
ALTER TABLE public.embarques ENABLE TRIGGER trg_embarque_tarifa_aun_no_vigente;
SET LOCAL ROLE authenticated;
UPDATE embarques SET shipper='Emisor de prueba',consignatario='Consignatario de prueba',etd=fecha_negocio_mx(),eta=fecha_negocio_mx()+1,
  transportista='Transportista de prueba',ciudad_origen='Monterrey',ciudad_destino='Saltillo' WHERE id=current_setting('audit.ship')::uuid;
DO $$
BEGIN
  PERFORM avanzar_estado_embarque(current_setting('audit.ship')::uuid,'Confirmado',NULL,'Otro','Confirmación terrestre de prueba',gen_random_uuid());
  RAISE EXCEPTION 'Confirmación antes del handover';
EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'LC_HANDOVER_PENDIENTE:%' THEN RAISE; END IF;
END $$;
ROLLBACK TO historico;
SELECT set_config('request.jwt.claims','{"role":"authenticated","sub":"b1234500-0000-4000-8000-000000000002"}',true);
SELECT cotizacion_pasar_a_handover('b1234500-0000-4000-8000-000000000017');
RESET ROLE;
DO $$
DECLARE k uuid := 'b1234500-0000-4000-8000-000000000017';
BEGIN
  IF (SELECT count(*) FROM cotizacion_handovers WHERE cotizacion_id=k AND coordinador_id='b1234500-0000-4000-8000-000000000010')<>1 OR
     (SELECT count(*) FROM embarques WHERE cotizacion_id=k AND estado='Borrador')<>1 THEN RAISE EXCEPTION 'Liberación incompleta'; END IF;
END $$;
-- Autorizada antes de iniciar y aceptada en vigencia, sin programación manual.
ROLLBACK TO enviada;
RESET ROLE;
CREATE OR REPLACE FUNCTION public.fecha_negocio_mx() RETURNS date LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT (now() AT TIME ZONE 'America/Mexico_City')::date+2;
$$;
SET LOCAL ROLE authenticated;
SELECT aceptar_cotizacion_version('b1234500-0000-4000-8000-000000000017');
RESET ROLE;
DO $$
DECLARE k uuid := 'b1234500-0000-4000-8000-000000000017';
BEGIN
  IF (SELECT count(*) FROM cotizacion_handovers WHERE cotizacion_id=k AND coordinador_id='b1234500-0000-4000-8000-000000000010')<>1 OR
     (SELECT count(*) FROM embarques WHERE cotizacion_id=k AND estado='Borrador')<>1 OR
     EXISTS (SELECT 1 FROM cotizacion_estado_handover_programado(k) WHERE pendiente) THEN RAISE EXCEPTION 'Aceptación tardía sin traspaso único'; END IF;
END $$;
ROLLBACK;
