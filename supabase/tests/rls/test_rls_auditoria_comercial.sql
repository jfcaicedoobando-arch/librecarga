-- Laboratorio aislado. Las pruebas de Pricing se mantienen en pricing_subtotal_moneda_canonica.sql.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $test$
DECLARE
  org uuid := gen_random_uuid();
  admin_qa uuid := gen_random_uuid();
  vendedor uuid := gen_random_uuid();
  gerente uuid := gen_random_uuid();
  cliente uuid := gen_random_uuid();
  op uuid := gen_random_uuid();
  etapa uuid;
  cot uuid := gen_random_uuid();
  ventas jsonb := '[{"moneda":"MXN","precio_unitario":1500,"cantidad":1,"aplica_iva":true},
                    {"moneda":"USD","precio_unitario":15,"cantidad":1}]';
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES (org,'Comercial QA');
  SELECT id INTO STRICT etapa FROM public.crm_etapas_pipeline
    WHERE organization_id=org AND nombre='En cotización' AND permite_cotizar AND tipo='abierta';
  INSERT INTO auth.users(id,email) VALUES (admin_qa,'comercial-admin@example.invalid');
  INSERT INTO public.user_roles(user_id,role) VALUES (admin_qa,'super_admin');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',admin_qa,'role','authenticated')::text,true);
  DELETE FROM public.crm_etapas_pipeline WHERE organization_id=org;
  PERFORM public.reseed_organization_catalogs(org);
  PERFORM set_config('request.jwt.claims','',true);
  SELECT id INTO STRICT etapa FROM public.crm_etapas_pipeline
    WHERE organization_id=org AND nombre='En cotización' AND permite_cotizar AND tipo='abierta';
  UPDATE public.crm_etapas_pipeline SET nombre='Presupuesto' WHERE id=etapa;
  IF NOT (SELECT permite_cotizar FROM public.crm_etapas_pipeline WHERE id=etapa)
     OR EXISTS (SELECT FROM public.crm_etapas_pipeline WHERE organization_id=org AND id<>etapa AND permite_cotizar)
  THEN RAISE EXCEPTION 'CRM-01: identidad de etapa incorrecta'; END IF;

  INSERT INTO auth.users(id,email) VALUES (vendedor,'comercial-qa@example.invalid'),(gerente,'gerencia-qa@example.invalid');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES
    (org,vendedor,'vendedor'),(org,gerente,'gerente_comercial');
  INSERT INTO public.clientes(id,organization_id,nombre,email)
    VALUES (cliente,org,'Cliente QA','comercial-cliente@example.invalid');
  INSERT INTO public.crm_oportunidades(id,organization_id,nombre,etapa_id,cliente_id,vendedor_id,vendedor_email,moneda)
    VALUES (op,org,'Oportunidad QA',etapa,cliente,vendedor,'comercial-qa@example.invalid','MXN');
  INSERT INTO public.cotizaciones(id,organization_id,folio,modo,tipo,cliente_id,moneda,oportunidad_id,conceptos_venta,tipo_cambio_usd)
    VALUES (cot,org,'COT-MIXTA-QA','Terrestre','Importación',cliente,'MXN',op,ventas,20);
  IF (SELECT subtotal FROM public.cotizaciones WHERE id=cot) IS DISTINCT FROM 1800
     OR (SELECT monto_estimado FROM public.crm_oportunidades WHERE id=op) IS DISTINCT FROM 1800
  THEN RAISE EXCEPTION 'COT-01: alta MXN'; END IF;
  UPDATE public.cotizaciones SET moneda='USD' WHERE id=cot;
  IF (SELECT subtotal FROM public.cotizaciones WHERE id=cot) IS DISTINCT FROM 90
  THEN RAISE EXCEPTION 'COT-01: base USD'; END IF;
  UPDATE public.cotizaciones SET tipo_cambio_usd=25 WHERE id=cot;
  IF (SELECT subtotal FROM public.cotizaciones WHERE id=cot) IS DISTINCT FROM 75
     OR (SELECT monto_estimado FROM public.crm_oportunidades WHERE id=op) IS DISTINCT FROM 75
  THEN RAISE EXCEPTION 'COT-01: sólo TC'; END IF;
  BEGIN
    UPDATE public.cotizaciones SET tipo_cambio_usd=NULL WHERE id=cot;
    RAISE EXCEPTION 'COT-01: se permitió quitar el TC';
  EXCEPTION WHEN SQLSTATE '22023' THEN
    IF SQLERRM <> 'LC_COT_TC_REQUERIDO' THEN RAISE; END IF;
  END;
  UPDATE public.cotizaciones SET moneda='MXN', tipo_cambio_usd=20 WHERE id=cot;
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',gerente,'role','authenticated')::text,true);
  PERFORM public.autorizar_cotizacion(cot,'Autorización de venta mixta de prueba');
  PERFORM set_config('request.jwt.claims','',true);
  UPDATE public.cotizaciones SET estado='Aceptada' WHERE id=cot;
  IF NOT EXISTS (SELECT FROM public.crm_oportunidades WHERE id=op AND valor_real=1800 AND monto_estimado=1800 AND moneda='MXN')
    OR NOT EXISTS (SELECT FROM public.cotizaciones WHERE id=cot AND conceptos_venta=ventas AND subtotal=1800)
  THEN RAISE EXCEPTION 'COT-01: cierre de venta mixta'; END IF;
  BEGIN
    UPDATE public.cotizaciones SET tipo_cambio_usd=30 WHERE id=cot;
    RAISE EXCEPTION 'COT-01: se revaluó una venta cerrada';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM NOT LIKE 'LC_COTIZACION_INMUTABLE%' THEN RAISE; END IF;
  END;
END;
$test$;
ROLLBACK;
