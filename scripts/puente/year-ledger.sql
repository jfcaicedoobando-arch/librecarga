-- Run on the isolated LP database only. Input is a masked ledger, never raw XML or credentials.
BEGIN;
CREATE TEMP TABLE fixture AS SELECT $json$MASKED_LEDGER$json$::jsonb input;
DO $test$
DECLARE
  actor uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); co text:='year_'||org;
  h text:=md5(co)||md5(co); company_rfc text:='XAXX010101001';
  base text; after_run text; n integer; p integer;
BEGIN
  INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.test');
  INSERT INTO organizations(id,name,owner_user_id) VALUES(co,'Replay',actor);
  INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
    VALUES(co,actor,co,'Replay',company_rfc,'601','64000');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
  PERFORM lc_set_enabled(co,true);
  INSERT INTO lc_links(company_id,org_id,rfc,cutoff,token_hash) VALUES(co,org,company_rfc,'2026-01-01',h);
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
    SELECT DISTINCT co||c,co,c||'.01',c,'ACTIVO','DEUDORA',1,true,c||'.01',0
    FROM fixture,jsonb_to_recordset(input->'lines') x(c text);
  INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,cfdi_uuid,origin,review_status)
    SELECT co||id,co,tipo,f,d,2026,extract(month from d),'Replay',u,'ADD_AUTO',s
    FROM fixture,jsonb_to_recordset(input->'journals') x(id text,tipo text,f int,d date,u text,s text);
  INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,cfdi_uuid)
    SELECT gen_random_uuid()::text,co||x.p,co||c,c||'.01',c,dr,cr,u
    FROM fixture,jsonb_to_recordset(input->'lines') x(p text,c text,dr numeric,cr numeric,u text);
  INSERT INTO cfdi_documents(id,company_id,uuid,fecha,tipo_comprobante,direction,emisor_rfc,emisor_nombre,
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id)
    SELECT co||u,co,u,d,kind,dir,CASE WHEN dir='EMITIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'A',
      CASE WHEN dir='RECIBIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'B','Replay',cur,rate,a,'<doc/>',s,method,co||x.p
    FROM fixture,jsonb_to_recordset(input->'docs') x(u text,d date,kind text,dir text,cur text,rate numeric,a numeric,s text,method text,p text);
  SET CONSTRAINTS ALL IMMEDIATE;
  ANALYZE public.polizas;
  ANALYZE public.poliza_movements;
  ANALYZE public.cfdi_documents;
  EXECUTE format($view$CREATE TEMP VIEW ledger AS SELECT md5(string_agg(md5(row_to_json(j)::text||row_to_json(m)::text),'' ORDER BY j.id,m.id)) fingerprint
    FROM polizas j LEFT JOIN poliza_movements m ON m.poliza_id=j.id WHERE j.company_id=%L$view$,co);
  SELECT fingerprint INTO base FROM ledger;
  CREATE TEMP TABLE requests AS SELECT jsonb_build_object('id',gen_random_uuid(),'org',org,'source',CASE WHEN d.direction='RECIBIDO' AND d.tipo_comprobante='P' THEN 'supplier:'||d.uuid ELSE d.uuid END,'version',1,
      'kind',CASE WHEN d.tipo_comprobante='P' THEN 'rep' ELSE
        CASE WHEN d.direction='EMITIDO' THEN 'sale' ELSE 'purchase' END||CASE WHEN d.tipo_comprobante='E' THEN '_credit' ELSE '' END END,
      'data',jsonb_build_object('state','active','date',d.fecha::date,'reference',d.uuid,'amount',d.total,'currency',d.moneda,
        'rate',d.tipo_cambio,'uuid',d.uuid,'rfc','CCC010101CC1')) event,d.poliza_id
    FROM cfdi_documents d WHERE d.company_id=co;
  SELECT count(*) INTO n FROM requests;
  IF n=0 OR base IS NULL OR (SELECT count(distinct periodo) FROM polizas WHERE company_id=co)<>12 THEN RAISE EXCEPTION 'Incomplete year'; END IF;
  CREATE TEMP TABLE first_pass AS SELECT event,poliza_id,lc_receive(h,event) ack FROM requests;
  IF EXISTS(SELECT FROM first_pass WHERE poliza_id IS NOT NULL AND
    (coalesce(ack->>'status','') NOT IN ('blocked','linked') OR (ack->>'status'='linked' AND ack->>'poliza_id' IS DISTINCT FROM poliza_id))) THEN
    RAISE EXCEPTION 'Existing journal not protected';
  END IF;
  FOR p IN 1..10 LOOP
    IF EXISTS(SELECT FROM first_pass WHERE lc_receive(h,event) IS DISTINCT FROM ack) THEN RAISE EXCEPTION 'Receipt changed'; END IF;
    SELECT fingerprint INTO after_run FROM ledger;
    IF base IS DISTINCT FROM after_run OR (SELECT count(*) FROM lc_proposals WHERE company_id=co)<>n THEN RAISE EXCEPTION 'Duplicate or ledger drift'; END IF;
  END LOOP;
  RAISE NOTICE 'Stable ledger: % documents, 10 retries', n;
END $test$;
SELECT ack->>'status',poliza_id IS NOT NULL AS preexisting,event->>'kind',count(*) FROM first_pass GROUP BY 1,2,3 ORDER BY 1,3;
ROLLBACK;
