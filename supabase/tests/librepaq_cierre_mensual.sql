-- Fuentes y acuses ficticios. No depende de datos de clientes ni de conexiones reales.
BEGIN;
DO $test$
DECLARE
  tenant uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); bank uuid:=gen_random_uuid();
  cutoff_day date:='2026-01-01'; jan date:='2026-01-31'; feb date:='2026-02-28';
  event_key uuid; event_doc jsonb; answer jsonb; detail jsonb; state_name text;
  customer uuid:=gen_random_uuid(); ship uuid:=gen_random_uuid(); sale_id uuid:=gen_random_uuid();
  vendor uuid:=gen_random_uuid(); category_id uuid:=gen_random_uuid(); purchase_id uuid:=gen_random_uuid();
  credit_id uuid:=gen_random_uuid(); metric text; total numeric;
BEGIN
  IF has_function_privilege('anon','public.lp_closing_detail(uuid,date,integer,text)','execute')
    OR has_function_privilege('authenticated','public.lp_closing_detail(uuid,date,integer,text)','execute')
    OR has_function_privilege('authenticated','public.lp_closing_summary(uuid,date)','execute')
    OR has_function_privilege('anon','public.lp_closing_summary(uuid,date)','execute')
    OR has_function_privilege('service_role','public.lp_closing_coverage(uuid,date,date)','execute')
    OR has_function_privilege('service_role','public.lp_closing_components(uuid,date,text)','execute')
    OR NOT has_function_privilege('service_role','public.lp_closing_summary(uuid,date)','execute')
    OR NOT has_function_privilege('service_role','public.lp_closing_detail(uuid,date,integer,text)','execute')
    THEN RAISE EXCEPTION 'Permisos de diagnóstico incorrectos'; END IF;
  IF (SELECT count(*) FROM pg_catalog.pg_proc p
    WHERE p.pronamespace='mcp_privado'::regnamespace
      AND (p.proname IN ('lp_repartos','lp_aplicaciones','lp_saldos','lp_costo_cubierto')
       OR (p.proname LIKE 'lp_source%' AND p.pronargs=6))
      AND NOT p.prosecdef AND p.provolatile IN ('i','s') AND p.proowner='postgres'::regrole
      AND p.proconfig @> ARRAY['search_path=""']
      AND NOT has_function_privilege('anon',p.oid,'execute')
      AND NOT has_function_privilege('authenticated',p.oid,'execute')
      AND NOT has_function_privilege('service_role',p.oid,'execute'))<>12
    THEN RAISE EXCEPTION 'Los lectores internos del lote deben ser privados'; END IF;
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Cierre mensual'),(other,'Cierre aislado');
  INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
    VALUES(bank,tenant,'Banco A','BBVA','MXN',230.04,'2025-12-20'),
      (gen_random_uuid(),tenant,'Banco B','BBVA','MXN',-30,'2026-02-05');
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state) VALUES
    (tenant,'qa-cierre','AAA010101AAA',cutoff_day,'paused'),(other,'qa-control','BBB010101BBB',cutoff_day,'active');

  BEGIN
    PERFORM public.lp_closing_summary(tenant,public.fecha_negocio_mx()+1);
    RAISE EXCEPTION 'Se admitió una fecha futura';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_closing_detail(tenant,cutoff_day-1);
    RAISE EXCEPTION 'Se admitió una fecha previa al corte';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_closing_detail(tenant,jan,0,'otro');
    RAISE EXCEPTION 'Se admitió una métrica inválida';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN
    PERFORM public.lp_closing_detail(tenant,jan,-1);
    RAISE EXCEPTION 'Se admitió una página negativa';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;

  answer:=public.lp_closing_summary(tenant,jan);
  IF NOT answer @> '{"sources":1,"covered":0,"unacknowledged":0,"incomplete":1,"cutoff":"2026-01-01",
      "expected":{"cxc":0,"cxp":0,"banks":230.04,"revenue":0,"costs":0}}'
    OR right(answer->>'asOf',1)<>'Z'
    OR NOT public.lp_closing_detail(tenant,jan) @> '{"count":1,"rows":[{"issue":"not_seeded","event_id":null}]}'
    OR NOT public.lp_closing_summary(other,jan) @> '{"sources":0,"covered":0,"expected":{"banks":0}}'
    THEN RAISE EXCEPTION 'Faltante de semilla, apertura o aislamiento incorrectos %',answer; END IF;
  event_doc:=public.lp_source(tenant,'receipt','opening:'||bank,cutoff_day);
  INSERT INTO public.lp_outbox(org,kind,source,status,payload) VALUES
    (tenant,'receipt','opening:'||bank,'approved',event_doc||'{"amount":100}') RETURNING id INTO event_key;
  IF NOT public.lp_closing_detail(tenant,jan) @> '{"rows":[{"issue":"source_changed"}]}'
    THEN RAISE EXCEPTION 'Acuse de un origen diferente'; END IF;
  INSERT INTO public.lp_outbox(org,kind,source) VALUES(tenant,'receipt','opening:'||bank) RETURNING id INTO event_key;
  IF NOT public.lp_closing_detail(tenant,jan) @> '{"count":1,"rows":[{"issue":"in_transit"}]}'
    THEN RAISE EXCEPTION 'Una versión antigua ocultó el reenvío'; END IF;
  FOREACH state_name IN ARRAY ARRAY['failed','pending','blocked','rejected'] LOOP
    UPDATE public.lp_outbox SET status=state_name WHERE id=event_key;
    IF public.lp_closing_detail(tenant,jan)#>>'{rows,0,issue}' IS DISTINCT FROM state_name
      THEN RAISE EXCEPTION 'Estado oculto %',state_name; END IF;
    answer:=public.lp_closing_summary(tenant,jan);
    IF state_name='failed' AND NOT answer @> '{"unacknowledged":1,"incomplete":0}'
       OR state_name<>'failed' AND NOT answer @> '{"unacknowledged":0,"incomplete":1}'
      THEN RAISE EXCEPTION 'Acuse contado dos veces %',answer; END IF;
  END LOOP;
  UPDATE public.lp_outbox SET status='sending' WHERE id=event_key;
  UPDATE public.lp_outbox SET status='linked',payload=event_doc||'{"extra":"privado"}' WHERE id=event_key;
  IF NOT public.lp_closing_summary(tenant,jan) @> '{"sources":1,"covered":1,"unacknowledged":0,"incomplete":0}'
    OR public.lp_closing_detail(tenant,jan,0,'banks')#>>'{rows,0,event_id}' IS DISTINCT FROM event_key::text
    OR public.lp_closing_detail(tenant,jan,0,'banks')::text LIKE '%privado%'
    OR NOT public.lp_closing_summary(tenant,feb) @> '{"sources":2,"covered":1,"expected":{"banks":200.04}}'
    THEN RAISE EXCEPTION 'Huella, versión o corte de apertura incorrectos'; END IF;
  -- La repetición del acuse pendiente no suma otra entrega. Un estado tardío
  -- tampoco debe reemplazar al acuse definitivo de secuencia mayor.
  PERFORM public.lp_ack(tenant,jsonb_build_array(
    jsonb_build_object('event_id',event_key,'seq',1,'status','pending'),
    jsonb_build_object('event_id',event_key,'seq',1,'status','pending')));
  IF NOT public.lp_closing_summary(tenant,jan) @> '{"sources":1,"incomplete":1,"unacknowledged":0,"covered":0}'
    THEN RAISE EXCEPTION 'Duplicación de acuse pendiente'; END IF;
  PERFORM public.lp_ack(tenant,jsonb_build_array(jsonb_build_object('event_id',event_key,'seq',2,'status','linked')));
  PERFORM public.lp_ack(tenant,jsonb_build_array(jsonb_build_object('event_id',event_key,'seq',1,'status','pending')));
  IF NOT public.lp_closing_summary(tenant,jan) @> '{"sources":1,"incomplete":0,"unacknowledged":0,"covered":1}'
    THEN RAISE EXCEPTION 'Un acuse tardío ocultó el resultado definitivo'; END IF;

  INSERT INTO public.clientes(id,organization_id,nombre,email) VALUES(customer,tenant,'QA','cierre@example.test');
  INSERT INTO public.embarques(id,organization_id,cliente_id,expediente,modo,tipo,estado,tipo_cambio_usd)
    VALUES(ship,tenant,customer,'DEMO-2026-718566','Marítimo','Importación','Confirmado',20);
  INSERT INTO public.facturas(id,organization_id,cliente_id,cliente_nombre,numero,embarque_id,fecha_emision,fecha_vencimiento,
      moneda,subtotal,iva,total,estado,metodo_pago)
    VALUES(sale_id,tenant,customer,'QA','LP-CIE-01',ship,cutoff_day+1,feb,'MXN',100,16,116,'Borrador','PPD');
  INSERT INTO public.conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
    VALUES(sale_id,tenant,ship,'Flete',1,80.13,80.13,'MXN'),(sale_id,tenant,ship,'CUS-DTA',1,19.87,19.87,'MXN');
  UPDATE public.facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text WHERE id=sale_id;

  INSERT INTO public.proveedores(id,organization_id,nombre,categoria,tipo,origen_proveedor,pais)
    VALUES(vendor,tenant,'Naviera QA','Logistico','Naviera','Extranjero','Estados Unidos');
  INSERT INTO public.presupuesto_categorias(id,organization_id,nombre) VALUES(category_id,tenant,'Flete');
  INSERT INTO public.proveedor_facturas(id,organization_id,proveedor_id,categoria_presupuesto_id,folio_proveedor,
      moneda,subtotal,iva,total,estado,estado_aprobacion,fecha_emision,uuid_fiscal,archivo_xml_url,archivo_pdf_url,rfc_proveedor)
    VALUES(purchase_id,tenant,vendor,category_id,'LP-CIE-CFDI','MXN',100,16,116,'Vigente','aprobada',cutoff_day,
        gen_random_uuid(),'privado.xml','privado.pdf','AAA010101AAA');
  INSERT INTO public.proveedor_notas_credito(id,organization_id,proveedor_factura_id,fecha,folio_nc,
      monto,subtotal,moneda,estado,uuid_fiscal,archivo_xml_url,archivo_pdf_url)
    VALUES(credit_id,tenant,purchase_id,cutoff_day+3,'LP-CIE-NC',11.60,10,'MXN','Borrador',gen_random_uuid(),'nc.xml','nc.pdf');
  UPDATE public.proveedor_notas_credito SET estado='Aprobada' WHERE id=credit_id;
  UPDATE public.proveedor_notas_credito SET estado='Aplicada' WHERE id=credit_id;

  answer:=public.lp_closing_summary(tenant,jan);
  detail:=public.lp_closing_detail(tenant,jan,0,'revenue');
  IF NOT answer @> '{"expected":{"cxc":116,"revenue":80.13,"costs":90,"cxp":104.40}}'
    OR NOT answer @> '{"sources":4,"incomplete":0,"covered":1,"unacknowledged":3}'
    OR NOT public.lp_closing_detail(tenant,jan) @> '{"rows":[{"issue":"incomplete","status":"queued"}]}'
    OR NOT detail @> '{"count":1,"rows":[{"kind":"sale","reference":"LP-CIE-01","value":80.13}]}'
    OR detail#>>'{rows,0,source}' IS DISTINCT FROM sale_id::text
    OR detail#>>'{rows,0,shipmentId}' IS DISTINCT FROM ship::text
    OR detail#>>'{rows,0,event_id}' IS NULL
    OR NOT public.lp_closing_detail(tenant,jan,0,'costs') @> '{"count":2,"rows":[{"kind":"purchase_credit","value":-10}]}'
    OR NOT public.lp_closing_summary(tenant,feb) @> '{"expected":{"cxc":116,"revenue":0,"costs":0,"cxp":104.40}}'
    THEN RAISE EXCEPTION 'Flujo mensual, terceros, saldo o trazabilidad incorrectos % %',answer,detail; END IF;
  -- La posición, no el folio ni el importe, distingue repartos del mismo documento.
  IF (SELECT count(*) FROM mcp_privado.lp_repartos(tenant,'sale',
      ARRAY[sale_id,sale_id,sale_id],ARRAY[116,0,0.01]) r
      WHERE r.bruto=public.lp_document_split_gross(tenant,'sale',sale_id,(ARRAY[116,0,0.01])[r.posicion])
        AND r.neto=public.lp_document_split(tenant,'sale',sale_id,(ARRAY[116,0,0.01])[r.posicion])
        AND (r.posicion<>2 OR (r.neto='[]' AND jsonb_array_length(r.bruto)=2)))<>3
    THEN RAISE EXCEPTION 'El lote mezcló importes o eliminó una partida del reparto bruto'; END IF;
  IF (SELECT count(*) FROM mcp_privado.lp_saldos(tenant,'purchase',
      ARRAY[purchase_id,purchase_id,purchase_id],ARRAY[cutoff_day-1,cutoff_day,jan]) s
      WHERE s.saldo=CASE s.fecha WHEN cutoff_day-1 THEN 0 WHEN cutoff_day THEN 116 ELSE 104.40 END)<>3
    OR public.lp_open_at(other,'purchase',purchase_id,jan) IS DISTINCT FROM 0
    OR public.lp_document_split(other,'purchase_credit',credit_id,10) IS DISTINCT FROM '[]'::jsonb
    THEN RAISE EXCEPTION 'Se cruzaron organizaciones o fechas de aplicación de la nota'; END IF;
  IF EXISTS (
    SELECT FROM public.lp_financial_sources s WHERE s.organization_id=tenant AND s.variant=''
      AND s.kind IN ('sale','purchase','purchase_credit')
      AND mcp_privado.lp_source_before_cost_coverage(tenant,s.kind,s.id::text,cutoff_day,s,
        public.lp_document_split(tenant,s.kind,s.id,s.amount))
        IS DISTINCT FROM public.lp_source_before_cost_coverage(tenant,s.kind,s.id::text,cutoff_day)
  ) THEN RAISE EXCEPTION 'El procesamiento del lote difiere de la lectura individual'; END IF;
  BEGIN
    PERFORM mcp_privado.lp_source_base(other,s.kind,s.id::text,cutoff_day,s,NULL)
      FROM public.lp_financial_sources s WHERE s.organization_id=tenant AND s.kind='sale' AND s.id=sale_id;
    RAISE EXCEPTION 'Se admitió una fila ajena en el cierre';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM<>'El origen no corresponde a la clave del cierre' THEN RAISE; END IF;
  END;

  FOREACH metric IN ARRAY ARRAY['banks','cxc','cxp','revenue','costs'] LOOP
    detail:=public.lp_closing_detail(tenant,jan,0,metric);
    SELECT sum((v->>'value')::numeric) INTO total FROM jsonb_array_elements(detail->'rows') v;
    IF total IS DISTINCT FROM (answer->'expected'->>metric)::numeric OR detail::text LIKE '%privado%'
      THEN RAISE EXCEPTION 'El detalle de % no coincide con el saldo nativo',metric; END IF;
  END LOOP;

  INSERT INTO public.lp_outbox(org,kind,source,payload,status)
    SELECT other,'advance','ausente-'||i,'{"state":"active","date":"2026-01-30"}','approved'
    FROM generate_series(1,52) i;
  IF NOT public.lp_closing_summary(other,jan) @> '{"sources":52,"incomplete":52,"covered":0,"unacknowledged":0}'
    OR jsonb_array_length(public.lp_closing_detail(other,jan)->'rows')<>50
    OR jsonb_array_length(public.lp_closing_detail(other,jan,1)->'rows')<>2
    OR NOT public.lp_closing_detail(other,jan,2) @> '{"count":52,"rows":[]}'
    OR public.lp_closing_summary(tenant,jan)-'asOf' IS DISTINCT FROM answer-'asOf'
    THEN RAISE EXCEPTION 'Huérfanos, aislamiento o paginación incorrectos'; END IF;
  UPDATE public.lp_connections SET state='revoked' WHERE org=other;
  BEGIN
    PERFORM public.lp_closing_summary(other,jan);
    RAISE EXCEPTION 'Se consultó una vinculación revocada';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
-- Orígenes heredados que ya no se pueden crear con los validadores actuales.
CREATE TABLE public.lp_test_closing AS SELECT * FROM public.lp_financial_sources WITH NO DATA;
CREATE OR REPLACE VIEW public.lp_financial_sources AS SELECT * FROM public.lp_test_closing;
DO $legacy$
DECLARE
  tenant uuid:=gen_random_uuid(); day0 date:='2026-02-06'; duplicate_id uuid:=gen_random_uuid();
  result jsonb;
BEGIN
  INSERT INTO public.organizations(id,nombre) VALUES(tenant,'Cierre heredado');
  INSERT INTO public.lp_connections(org,company,rfc,cutoff,state) VALUES(tenant,'qa-anterior','AAA010101AAA',day0,'paused');
  INSERT INTO public.lp_test_closing VALUES
    (tenant,'receipt',gen_random_uuid(),'',day0,'USD',10,NULL,'Cobro','active','{"method":"01"}'),
    (tenant,'sale',gen_random_uuid(),'',day0,'MXN',10,1,'Cancelada','cancelled','{"_base":10,"_end":"2026-02-07"}'),
    (tenant,'sale',gen_random_uuid(),'',day0,'MXN',10,1,'Primera','active',
      jsonb_build_object('_base',10,'uuid',upper(duplicate_id::text))),
    (tenant,'purchase',gen_random_uuid(),'',day0,'MXN',10,1,'Segunda','active',
      jsonb_build_object('_base',10,'uuid',lower(duplicate_id::text)));
  result:=public.lp_closing_detail(tenant,day0+1);
  IF NOT result @> '{"count":4,"rows":[{"issue":"missing_rate"},{"issue":"cancelled"},
        {"issue":"duplicate","reference":"Primera"},{"issue":"duplicate","reference":"Segunda"}]}'
    THEN RAISE EXCEPTION 'Omite el diagnóstico de paridad, baja o duplicado %',result; END IF;
  -- La unión de los documentos de la cola con las fuentes conserva la multiplicidad.
  INSERT INTO public.lp_test_closing VALUES
    (tenant,'sale',duplicate_id,'',day0,'MXN',1,1,'Clave repetida 1','active','{"_base":1}'),
    (tenant,'sale',duplicate_id,'',day0,'MXN',2,1,'Clave repetida 2','active','{"_base":2}');
  IF (SELECT count(*) FROM public.lp_closing_coverage(tenant,day0+1,day0)
        WHERE kind='sale' AND source=duplicate_id::text AND issue='duplicate')<>2
    THEN RAISE EXCEPTION 'Se ocultó o multiplicó un origen duplicado'; END IF;
END $legacy$;
ROLLBACK;
