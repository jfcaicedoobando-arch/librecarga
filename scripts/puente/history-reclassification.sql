-- Project an anonymized journal into a disposable company. Never execute a backup.
BEGIN;
SET LOCAL statement_timeout='150s';
CREATE TEMP TABLE fixture AS SELECT MASKED_INPUT AS input;
CREATE TEMP TABLE result(details jsonb);
DO $test$
DECLARE
  actor uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); co text:='rc_'||org;
  company_rfc text:='XAXX010101001'; expense text:='601-01-003'; cost text:='501-01-001';
  entries int; original int; pilot int; base numeric; delta numeric; fiscal_hash text;
  rule jsonb; page jsonb; request jsonb; receipt jsonb; adj jsonb; account_check boolean;
BEGIN
  INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.test');
  INSERT INTO organizations(id,name,owner_user_id) VALUES(co,'Reclassification',actor);
  INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
    VALUES(co,actor,co,'Reclassification',company_rfc,'601','64000');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM lc_set_enabled(co,true);
  INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash)
    VALUES(co,org,company_rfc,'2026-01-01',md5(co)||md5(co));
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency,initial_balance)
    SELECT co||code,co,code,code,type,nature,3,true,"satGroupCode",currency,0
    FROM fixture,jsonb_to_recordset(input->'accounts') x(code text,type text,nature text,"satGroupCode" text,currency text);
  INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,cfdi_uuid,origin,review_status)
    SELECT co||id,co,tipo,f,d,2026,extract(month from d),'Replay',u,'ADD_AUTO',s
    FROM fixture,jsonb_to_recordset(input->'journals') x(id text,tipo text,f int,d date,u text,s text);
  GET DIAGNOSTICS original=ROW_COUNT;
  INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,cfdi_uuid)
    SELECT gen_random_uuid()::text,co||p,co||c,c,c,dr,cr,u
    FROM fixture,jsonb_to_recordset(input->'lines') x(p text,c text,dr numeric,cr numeric,u text);
  -- Only generated labels, service codes, importes and discounts enter the database.
  CREATE TEMP TABLE expected AS SELECT x.* FROM fixture f CROSS JOIN LATERAL
    jsonb_to_recordset(f.input->'review') x(u text,supplier text,lines jsonb,mxn numeric,sub numeric,discount numeric,pilot boolean);

  ALTER TABLE expected ADD PRIMARY KEY(u);
  INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,clave_prod_serv,moneda,tipo_cambio,subtotal,descuento,
    total,xml_raw,status_sat,metodo_pago,poliza_id)
    SELECT co||x.u,co,x.u,d,kind,dir,coalesce(t.supplier,'CCC010101CC1'),'Proveedor',
      CASE WHEN dir='RECIBIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'Cliente',
      coalesce(t.lines->0->>'label','Replay'),coalesce(t.lines->0->>'code',''),cur,coalesce(rate,1),coalesce(t.sub,0),
      coalesce(t.discount,0),a,xmlelement(name "Comprobante",xmlelement(name "Conceptos",
        (SELECT xmlagg(xmlelement(name "Concepto",xmlattributes(n->>'label' AS "Descripcion",
           n->>'code' AS "ClaveProdServ",n->>'a' AS "Importe",n->>'discount' AS "Descuento")) ORDER BY pos)
         FROM jsonb_array_elements(t.lines) WITH ORDINALITY l(n,pos))))::text,s,method,co||x.p
    FROM fixture CROSS JOIN LATERAL jsonb_to_recordset(input->'docs')
      x(u text,d date,kind text,dir text,cur text,rate numeric,a numeric,s text,method text,p text)
    LEFT JOIN expected t ON t.u=x.u;
  SET CONSTRAINTS ALL IMMEDIATE;
  ANALYZE public.polizas;
  ANALYZE public.poliza_movements;
  ANALYZE public.cfdi_documents;
  SELECT count(*),sum(mxn)/100 INTO entries,base FROM expected;
  SELECT count(*),sum(mxn)/100 INTO pilot,delta FROM expected WHERE expected.pilot;
  IF pilot=0 OR delta<=0 THEN RAISE EXCEPTION 'Missing pilot'; END IF;
  CREATE TEMP TABLE original_rows AS
    SELECT j.id,m.id AS mid,to_jsonb(j) AS header,to_jsonb(m) AS detail FROM polizas j
    JOIN poliza_movements m ON m.poliza_id=j.id WHERE j.company_id=co;
  IF EXISTS(SELECT id FROM original_rows GROUP BY id HAVING sum((detail->>'cargo')::numeric-(detail->>'abono')::numeric)<>0)
     OR (SELECT count(DISTINCT id) FROM original_rows)<>original
    THEN RAISE EXCEPTION 'Unbalanced source or empty journal'; END IF;
  SELECT md5(string_agg(to_jsonb(d)::text,'' ORDER BY d.id)) INTO fiscal_hash FROM cfdi_documents d WHERE d.company_id=co;
  CREATE TEMP TABLE receipts AS
  SELECT * FROM (
    SELECT t.u,t.state,jsonb_build_object('id',gen_random_uuid(),'org',org,'source',t.id,
      'version',1,'kind','purchase','data',jsonb_strip_nulls(jsonb_build_object(
        'state',t.state,'date',t.d,'reference',coalesce(t.ref,t.id),'amount',t.a,'currency',t.cur,
        'rate',CASE WHEN t.cur='MXN' THEN 1 ELSE d.tipo_cambio END,'uuid',t.u,'rfc',e.supplier,
        'issue',CASE WHEN t.state='cancelled' OR t.issue THEN 'Verificar soporte' END
      ))) AS event
    FROM fixture CROSS JOIN LATERAL jsonb_to_recordset(input->'purchases') t(
      id text,u text,state text,d date,ref text,a numeric,cur text,issue boolean)
    JOIN expected e ON e.u=t.u JOIN cfdi_documents d ON d.uuid=t.u AND d.company_id=co
  ) events CROSS JOIN LATERAL (SELECT lc_receive(md5(co)||md5(co),event) AS ack) reply;
  IF EXISTS (SELECT FROM receipts WHERE lc_receive(md5(co)||md5(co),event) IS DISTINCT FROM ack)
    OR (SELECT count(*) FROM expected e JOIN receipts r ON r.u=e.u
       JOIN cfdi_documents d ON d.company_id=co AND d.uuid=e.u
       WHERE e.pilot AND r.ack->>'status'='linked' AND r.ack->>'poliza_id'=d.poliza_id)<>pilot
    THEN RAISE EXCEPTION 'Inconsistent acknowledgement or pilot link'; END IF;
  rule:=lc_reclass_rule(co,jsonb_build_object('kind','purchase','concept','FLETE TERRESTRE',
    'category','flete_terrestre','targetId',co||cost,'validFrom','2026-01-01','validTo','2026-12-31'));
  CREATE TEMP TABLE checked(u text PRIMARY KEY,row_data jsonb);
  FOR n IN 0..(entries-1)/25 LOOP
    page:=lc_reclass_report(co,2026,0,n);
    IF (page->>'total')::int<>entries THEN RAISE EXCEPTION 'Unexpected count %',page->>'total'; END IF;
    INSERT INTO checked SELECT x->>'uuid',x FROM jsonb_array_elements(page->'rows') x;
  END LOOP;
  IF EXISTS(SELECT FROM checked c FULL JOIN expected e USING(u) WHERE
      c.row_data IS NULL OR e.u IS NULL OR (row_data->>'amount')::numeric*100 IS DISTINCT FROM e.mxn
      OR jsonb_array_length(row_data->'lines') IS DISTINCT FROM jsonb_array_length(e.lines)
      OR row_data->>'accountCode' IS DISTINCT FROM expense)
    THEN RAISE EXCEPTION 'Movement or XML mismatch'; END IF;
  IF EXISTS(SELECT FROM checked JOIN receipts USING(u) WHERE state='cancelled'
            AND row_data->>'issue' IS DISTINCT FROM 'cancelled') THEN RAISE EXCEPTION 'Unprotected cancellation'; END IF;
  IF EXISTS(SELECT FROM checked JOIN expected USING(u) WHERE expected.pilot AND row_data->>'issue' IS NOT NULL)
    THEN RAISE EXCEPTION 'Pilot blocked: %',(SELECT row_data->>'issue' FROM checked JOIN expected USING(u)
      WHERE expected.pilot AND row_data->>'issue' IS NOT NULL LIMIT 1); END IF;
  SELECT jsonb_agg(jsonb_build_object('movementId',row_data->>'movementId','fingerprint',row_data->>'fingerprint',
     'targetId',co||cost,'ruleId',rule->>'id','ruleVersion',rule->>'version','reason','Flete terrestre de prueba') ORDER BY u)
    INTO request FROM checked JOIN expected USING(u) WHERE expected.pilot;
  receipt:=lc_reclass_apply(co,request);
  IF jsonb_array_length(receipt)<>pilot OR lc_reclass_apply(co,request) IS DISTINCT FROM receipt
    OR (SELECT count(*) FROM polizas WHERE company_id=co)<>original+pilot
    OR (lc_reclass_report(co,2026,0,0,'','adjusted')->>'total')::int<>pilot
    THEN RAISE EXCEPTION 'Approval replay mismatch'; END IF;
  SELECT sum(m.cargo-m.abono) FILTER (WHERE account_code=cost)=delta
    AND sum(m.cargo-m.abono) FILTER (WHERE account_code=expense)=-delta
    AND count(*)=2*pilot AND bool_and(m.account_code IN (expense,cost))
    AND bool_and(j.review_status='APROBADA' AND j.approved_by::text=actor::text)
  INTO account_check FROM polizas j JOIN poliza_movements m ON m.poliza_id=j.id
    WHERE j.company_id=co AND j.origin='LIBRECARGA';
  IF account_check IS NOT TRUE THEN RAISE EXCEPTION 'Incorrect accounting effect'; END IF;
  FOR adj IN SELECT * FROM jsonb_array_elements(receipt) LOOP
    PERFORM lc_reclass_reverse(co,(adj->>'adjustmentId')::uuid,'Prueba de reversión');
    PERFORM lc_reclass_reverse(co,(adj->>'adjustmentId')::uuid,'Prueba de reversión');
  END LOOP;
  IF (SELECT count(*) FROM polizas WHERE company_id=co)<>original+2*pilot
    OR (lc_reclass_report(co,2026,0,0,'','reversed')->>'total')::int<>pilot
    OR EXISTS(SELECT j.periodo,m.account_code FROM polizas j JOIN poliza_movements m ON m.poliza_id=j.id
      WHERE j.company_id=co AND j.origin='LIBRECARGA' GROUP BY 1,2 HAVING sum(m.cargo-m.abono)<>0)
    OR EXISTS(SELECT j.id FROM polizas j JOIN poliza_movements m ON m.poliza_id=j.id
      WHERE j.company_id=co GROUP BY j.id HAVING sum(m.cargo)<>sum(m.abono))
    OR EXISTS(SELECT 1 FROM original_rows x LEFT JOIN polizas j ON x.id=j.id LEFT JOIN poliza_movements m ON x.mid=m.id
      WHERE x.header IS DISTINCT FROM to_jsonb(j) OR x.detail IS DISTINCT FROM to_jsonb(m))
    OR fiscal_hash IS DISTINCT FROM (SELECT md5(string_agg(to_jsonb(d)::text,'' ORDER BY d.id))
      FROM cfdi_documents d WHERE d.company_id=co)
    THEN RAISE EXCEPTION 'Reversal, journal or fiscal drift'; END IF;
  INSERT INTO result VALUES(jsonb_build_object('journals',original,'movements',(SELECT count(*) FROM original_rows),
    'reviewed',entries,'concepts',(SELECT sum(jsonb_array_length(lines)) FROM expected),'base',base,
    'events',(SELECT count(*) FROM receipts),'linked',(SELECT count(*) FROM receipts WHERE ack->>'status'='linked'),
    'approved',pilot,'costDelta',delta,'expenseDelta',-delta,'reversed',pilot,'repeated',true,
    'issues',(SELECT jsonb_object_agg(k,n) FROM (SELECT coalesce(row_data->>'issue','open') k,count(*) n
      FROM checked GROUP BY 1) grouped)));
END $test$;
SELECT details FROM result;
ROLLBACK;
