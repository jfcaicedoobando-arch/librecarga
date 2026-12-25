-- Filas de la vista con condiciones históricas ya no capturables desde la UI.
BEGIN;
CREATE TABLE public.lp_test_treasury AS SELECT * FROM public.lp_financial_sources WITH NO DATA;
CREATE OR REPLACE VIEW public.lp_financial_sources AS SELECT * FROM public.lp_test_treasury;
DO $test$
DECLARE
  org1 uuid:=gen_random_uuid(); org2 uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  future uuid:=gen_random_uuid(); source_id uuid:=gen_random_uuid();
  d date:=date '2026-08-06'; cutoff date:=date '2026-01-01';
  doc jsonb;
BEGIN
  IF has_function_privilege('authenticated','public.lp_source(uuid,text,text,date)','execute')
    THEN RAISE EXCEPTION 'lp_source expuesto al usuario'; END IF;
  INSERT INTO public.organizations(id,nombre) VALUES(org1,'Prueba de paridad'),(org2,'Contraste');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,org1,'Banco de prueba','BBVA','USD',300,d),(future,org1,'Otra cuenta','BBVA','MXN',500,d+1);
  INSERT INTO public.tipos_cambio_dof(fecha,usd_mxn,eur_mxn) VALUES (d,18,20),(d+1,19,21)
    ON CONFLICT (fecha) DO UPDATE SET usd_mxn=excluded.usd_mxn,eur_mxn=excluded.eur_mxn;
  IF public.lp_rate('USD',NULL,d) IS DISTINCT FROM 18 OR public.lp_rate('EUR',NULL,d) IS DISTINCT FROM 20
     OR public.lp_rate('USD',17,d) IS DISTINCT FROM 17 THEN RAISE EXCEPTION 'Paridad fiscal incorrecta'; END IF;
  INSERT INTO public.lp_test_treasury VALUES
    (org1,'receipt',source_id,'',d,'USD',10,NULL,'Entrada','active',jsonb_build_object('bankId',bank)),
    (org2,'receipt',source_id,'',d,'USD',10,21,'Ajeno','active',jsonb_build_object('bankId',bank)),
    (org1,'payment',source_id,'lot',d,'USD',10,1,'Lote','active',jsonb_build_object('bankId',bank)),
    (org1,'transfer',source_id,'',d,'USD',10,18,'Cambio','active',
      jsonb_build_object('bankId',bank,'targetBankId',future,'targetAmount',180,'targetCurrency','MXN'));
  doc:=public.lp_source(org1,'receipt',source_id::text,cutoff);
  IF doc->>'issue' IS NULL OR doc->>'rate' IS NOT NULL THEN RAISE EXCEPTION 'Se usó el DOF para el cobro'; END IF;
  doc:=public.lp_source(org1,'payment','lot:'||source_id,cutoff);
  IF doc->>'rate' IS NOT NULL OR doc->>'issue' IS NULL THEN RAISE EXCEPTION 'TC unitario aceptado en lote USD'; END IF;
  UPDATE public.lp_test_treasury SET doc_rate=18.50 WHERE organization_id=org1 AND kind='receipt';
  doc:=public.lp_source(org1,'receipt',source_id::text,cutoff);
  IF doc->>'issue' IS NOT NULL OR (doc->>'rate')::numeric IS DISTINCT FROM 18.5 THEN RAISE EXCEPTION 'Cobro corregido %',doc; END IF;
  IF public.lp_source(org2,'receipt',source_id::text,cutoff)->>'issue' IS NULL THEN RAISE EXCEPTION 'Banco de otra empresa'; END IF;
  IF public.lp_source(org1,'transfer',source_id::text,cutoff)->>'issue' IS NULL THEN RAISE EXCEPTION 'Traspaso anterior a la apertura'; END IF;
  UPDATE public.lp_test_treasury SET day=d+1 WHERE kind='transfer';
  IF public.lp_source(org1,'transfer',source_id::text,cutoff)->>'issue' IS NOT NULL THEN RAISE EXCEPTION 'Traspaso válido bloqueado'; END IF;
END $test$;
ROLLBACK;
