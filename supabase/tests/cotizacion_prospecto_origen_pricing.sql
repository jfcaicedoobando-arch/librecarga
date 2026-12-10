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
INSERT INTO costeo_tarifas(id,organization_id,modo,submodalidad,origen_ciudad,destino_ciudad,tipo_unidad,agente_id,flete_base,moneda,vigente_desde,vigente_hasta,solicitud_pricing_id) VALUES('b1234500-0000-4000-8000-000000000013','b1234500-0000-4000-8000-000000000001','Terrestre','FTL','Monterrey','Saltillo','Caja seca','b1234500-0000-4000-8000-000000000015',100,'MXN',current_date-1,current_date+9,'b1234500-0000-4000-8000-000000000012');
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
SELECT set_config('audit.result',jsonb_build_object('op',current_setting('audit.op'),'quote','b1234500-0000-4000-8000-000000000017'::text,'link',current_setting('audit.link')::jsonb,'conversion',current_setting('audit.conversion')::jsonb,'estado_solicitud',(SELECT estado FROM crm_solicitudes_pricing WHERE id='b1234500-0000-4000-8000-000000000012'),'tarifa_de_solicitud',(SELECT solicitud_pricing_id FROM costeo_tarifas WHERE id='b1234500-0000-4000-8000-000000000013'),'tarifa_cotizacion',(SELECT tarifa_id FROM cotizaciones WHERE id='b1234500-0000-4000-8000-000000000017'),'solicitud_cotizacion',(SELECT pricing_solicitud_id FROM cotizaciones WHERE id='b1234500-0000-4000-8000-000000000017'))::text,true);

-- PASO Vendedor solicita autorización por 150 MXN y 100 MXN de costo
SELECT set_config('audit.sol_aut',solicitar_autorizacion_cotizacion('b1234500-0000-4000-8000-000000000017')::text,true);
-- PASO Administración autoriza y nace el handover
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
SELECT set_config('audit.aut',autorizar_cotizacion('b1234500-0000-4000-8000-000000000017','Aprobación del expediente sintético')::text,true);
-- PASO Vendedor envía y administración registra la aceptación
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000002'::text,'role','authenticated')::text,true);
UPDATE cotizaciones SET estado='Enviada' WHERE id='b1234500-0000-4000-8000-000000000017';
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
SELECT set_config('audit.acept',aceptar_cotizacion_version('b1234500-0000-4000-8000-000000000017')::text,true);
SELECT set_config('audit.ship',(SELECT embarque_id::text FROM cotizaciones WHERE id='b1234500-0000-4000-8000-000000000017'),true);
SELECT set_config('audit.pre',(SELECT estado::text FROM cotizaciones WHERE id='b1234500-0000-4000-8000-000000000017'),true);
SELECT set_config('audit.pre_ship',(SELECT estado::text FROM embarques WHERE cotizacion_id='b1234500-0000-4000-8000-000000000017'),true);
-- PASO Coordinación comprueba borrador y confirma el expediente terrestre
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000010'::text,'role','authenticated')::text,true);
UPDATE embarques SET shipper='Emisor de prueba',consignatario='Consignatario de prueba',etd=current_date,eta=current_date+1,transportista='Transportista de prueba',ciudad_origen='Monterrey',ciudad_destino='Saltillo' WHERE cotizacion_id='b1234500-0000-4000-8000-000000000017';
SELECT set_config('audit.avanzo',avanzar_estado_embarque(current_setting('audit.ship')::uuid,'Confirmado',NULL,'Otro','Confirmación terrestre de prueba',gen_random_uuid())::text,true);
-- PASO Verificar correspondencia de documentos y estados
SELECT set_config('request.jwt.claims',jsonb_build_object('sub','b1234500-0000-4000-8000-000000000003'::text,'role','authenticated')::text,true);
DO $$DECLARE res jsonb; BEGIN
SELECT current_setting('audit.result')::jsonb||jsonb_build_object('lead',o.lead_id,'solicitud_oportunidad',s.oportunidad_id,'sol_aut',current_setting('audit.sol_aut')::jsonb,'autorizacion',current_setting('audit.aut')::jsonb,'aceptacion',current_setting('audit.acept')::jsonb,'handover',h.id,'coordinador',h.coordinador_id,'embarque',e.id,'expediente',e.expediente,'embarque_cotizacion',e.cotizacion_id,'estado_cot_postaceptacion',current_setting('audit.pre'),'estado_emb_postaceptacion',current_setting('audit.pre_ship'),'estado_cot_al_confirmar',c.estado,'estado_emb_al_confirmar',e.estado,'cotizacion_oportunidad',c.oportunidad_id,'ganadora',o.cotizacion_ganadora_id,'cliente_embarque',e.cliente_id,'cliente_cotizacion',c.cliente_id,'cliente_oportunidad',o.cliente_id,'cliente_lead',(SELECT cliente_convertido_id FROM crm_leads WHERE id=o.lead_id),'cliente_empresa',(SELECT cliente_id FROM crm_empresas WHERE id='b1234500-0000-4000-8000-000000000014')) INTO res
FROM crm_oportunidades o JOIN crm_solicitudes_pricing s ON s.oportunidad_id=o.id JOIN costeo_tarifas t ON t.solicitud_pricing_id=s.id JOIN cotizaciones c ON c.tarifa_id=t.id JOIN cotizacion_handovers h ON h.cotizacion_id=c.id JOIN embarques e ON e.cotizacion_id=c.id WHERE o.id=current_setting('audit.op')::uuid AND c.id='b1234500-0000-4000-8000-000000000017';
IF res IS NULL OR (res->>'op') IS DISTINCT FROM (res->>'cotizacion_oportunidad') OR (res->>'quote') IS DISTINCT FROM (res->>'ganadora') OR (res->>'cliente_embarque') IS DISTINCT FROM (res->>'cliente_oportunidad') OR  res->>'estado_cot_al_confirmar'<>'En operación' OR res->>'estado_emb_al_confirmar'<>'Confirmado' OR res->>'estado_emb_postaceptacion'<>'Borrador' THEN RAISE EXCEPTION 'Faltan vínculos o estado operativo: %',res; END IF;
IF (SELECT public.estado_bandeja_pricing(s) FROM public.crm_solicitudes_pricing s
     WHERE id = 'b1234500-0000-4000-8000-000000000012') IS DISTINCT FROM 'cotizada' THEN
  RAISE EXCEPTION 'COM-H11 estado final incorrecto';
END IF;
IF res->>'solicitud_cotizacion' IS DISTINCT FROM 'b1234500-0000-4000-8000-000000000012' THEN
  RAISE EXCEPTION 'COM-H15: falta el origen de Pricing tras convertir y confirmar %', res;
END IF;
PERFORM set_config('audit.result',res::text,true); END $$;

ROLLBACK;
