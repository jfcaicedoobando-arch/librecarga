-- Run on the isolated LP database only. Input is a masked ledger, never raw XML or credentials.
BEGIN;
SET LOCAL statement_timeout='150s';
CREATE TEMP TABLE fixture AS SELECT MASKED_INPUT input;
DO $test$
DECLARE
  actor uuid:=gen_random_uuid(); org uuid:=gen_random_uuid(); co text:='year_'||org;
  h text:=md5(co)||md5(co); company_rfc text:='XAXX010101001';
  base text; after_run text; n integer; p integer;
  report jsonb; monthly int;
  item record; reviewed int:=0; before_proposals text;
  as_of date; closing jsonb; cutoffs int:=0;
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
    receptor_rfc,receptor_nombre,concepto_principal,moneda,tipo_cambio,total,xml_raw,status_sat,metodo_pago,poliza_id,folio)
    SELECT co||u,co,u,d,kind,dir,CASE WHEN dir='EMITIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'A',
      CASE WHEN dir='RECIBIDO' THEN company_rfc ELSE 'CCC010101CC1' END,'B','Replay',cur,coalesce(rate,1),a,'<doc/>',s,method,co||x.p,coalesce(x.ref,'')
    FROM fixture,jsonb_to_recordset(input->'docs') x(u text,d date,kind text,dir text,cur text,rate numeric,a numeric,s text,method text,p text,ref text);
  SET CONSTRAINTS ALL IMMEDIATE;
  ANALYZE public.polizas;
  ANALYZE public.poliza_movements;
  ANALYZE public.cfdi_documents;
  EXECUTE format($view$CREATE TEMP VIEW ledger AS SELECT md5(string_agg(md5(row_to_json(j)::text||row_to_json(m)::text),'' ORDER BY j.id,m.id)) fingerprint
    FROM polizas j LEFT JOIN poliza_movements m ON m.poliza_id=j.id WHERE j.company_id=%L$view$,co);
  SELECT fingerprint INTO base FROM ledger;

  -- Only project what is available. Missing evidence stays in review.
  -- Correlation with the archive is by UUID. The candidate column is a test oracle only.
  CREATE TEMP TABLE requests AS
  SELECT jsonb_build_object('id',gen_random_uuid(),'org',org,'source',
    CASE t.kind WHEN 'rep_supplier' THEN 'supplier:'||t.id WHEN 'opening' THEN 'opening:'||t.id ELSE t.id END,
    'version',1,'kind',CASE t.kind WHEN 'rep_supplier' THEN 'rep'
      WHEN 'opening' THEN CASE WHEN t.a<0 THEN 'payment' ELSE 'receipt' END ELSE t.kind END,
    'data',jsonb_strip_nulls(jsonb_build_object('state',t.state,'date',t.d,
      'reference',coalesce(t.ref,t.id),'amount',CASE WHEN t.kind='opening' THEN abs(t.a) ELSE t.a END,
      'currency',t.cur,'rate',CASE WHEN t.cur='MXN' THEN 1 ELSE t.rate END,
      'bankId',CASE WHEN t.kind='opening' THEN t.id END,'openAmount',CASE WHEN t.kind='opening' THEN abs(t.a) END,
      'category',CASE WHEN t.kind='opening' THEN 'apertura_bancaria' END,
      'uuid',t.u,'foreign',t.foreign_doc AND t.u IS NULL,'rfc','CCC010101CC1',
      'issue',CASE WHEN t.state='cancelled' THEN 'Fecha de baja no disponible en la proyección'
                   WHEN t.kind IN ('payment','receipt') THEN 'La proyección carece de banco y aplicaciones acreditadas'
                   WHEN t.kind='opening' THEN 'Saldo inicial pendiente de extracto y auxiliar'
                   WHEN t.foreign_doc AND t.u IS NULL THEN 'El PDF original no forma parte de la proyección'
                   WHEN t.issue OR (t.cur<>'MXN' AND t.rate IS NULL) THEN 'Revisar soporte de origen' END)))
    AS event,t.candidate,t.trash,t.confirmed,t.expected
  FROM fixture,jsonb_to_recordset(input->'items') t(id text,kind text,d date,cur text,a numeric,ref text,
      u text,state text,foreign_doc boolean,issue boolean,rate numeric,candidate text,trash boolean,confirmed boolean,expected boolean)
  WHERE t.kind IN ('purchase','sale','rep','sale_credit','rep_supplier','receipt','payment','opening');
  SELECT count(*) INTO n FROM requests;
  IF n=0 OR base IS NULL OR (SELECT count(distinct periodo) FROM polizas WHERE company_id=co)<>12
    THEN RAISE EXCEPTION 'Incomplete history'; END IF;
  CREATE TEMP TABLE first_pass AS SELECT *,lc_receive(h,event) ack FROM requests;
  IF EXISTS (SELECT FROM first_pass WHERE event->>'kind' IN ('receipt','payment')
    AND (ack->>'status' IS DISTINCT FROM 'blocked' OR ack->>'poliza_id' IS NOT NULL))
    THEN RAISE EXCEPTION 'An unverified bank movement escaped review'; END IF;
  IF EXISTS(SELECT FROM first_pass WHERE
      (event->'data'->>'state'='cancelled' OR candidate IS NOT NULL) AND ack->>'status' IN ('linked','approved'))
    THEN RAISE EXCEPTION 'Unsafe historic match'; END IF;
  IF EXISTS(SELECT FROM first_pass f LEFT JOIN cfdi_documents d
         ON d.company_id=co AND d.uuid=f.event->'data'->>'uuid'
         WHERE f.ack->>'status'='linked' AND (d.poliza_id IS NULL OR d.poliza_id IS DISTINCT FROM f.ack->>'poliza_id'))
    THEN RAISE EXCEPTION 'Wrong journal'; END IF;
  IF EXISTS(SELECT FROM first_pass WHERE ack->>'status'='linked' AND expected IS DISTINCT FROM true)
    THEN RAISE EXCEPTION 'Unexplained automatic match outside the reference set'; END IF;
  FOR p IN 1..10 LOOP
    IF EXISTS(SELECT FROM first_pass WHERE lc_receive(h,event) IS DISTINCT FROM ack)
      THEN RAISE EXCEPTION 'Receipt changed'; END IF;
    IF (SELECT count(*) FROM lc_proposals WHERE company_id=co)<>n THEN RAISE EXCEPTION 'Duplicate event'; END IF;
  END LOOP;
  report:=public.lc_history_report(co,2026);
  SELECT sum((public.lc_history_report(co,2026,m)->>'total')::int) INTO monthly FROM generate_series(1,12) m;
  IF (report->>'total')::int<>monthly OR (report->>'total')::int<>
      (SELECT count(*) FROM requests WHERE event->>'kind' NOT IN ('receipt','payment'))+
      (SELECT count(*) FROM cfdi_documents d WHERE company_id=co AND NOT EXISTS(
        SELECT FROM requests r WHERE r.event->'data'->>'uuid'=d.uuid))
    THEN RAISE EXCEPTION 'Month rows do not sum to annual population'; END IF;
  IF (report->'counts'->>'cancellation_conflict')::int IS DISTINCT FROM
       (SELECT count(*)::int FROM requests WHERE event->'data'->>'state'='cancelled')
    THEN RAISE EXCEPTION 'Missing cancellation conflict'; END IF;
  IF (report->>'uniqueUuids')::int IS DISTINCT FROM (SELECT count(DISTINCT u)::int FROM (
     SELECT upper(uuid) u FROM cfdi_documents WHERE company_id=co
     UNION ALL SELECT upper(event->'data'->>'uuid') FROM requests
  ) ids) THEN RAISE EXCEPTION 'Duplicate UUID count'; END IF;
  IF EXISTS(SELECT FROM first_pass WHERE candidate IS NOT NULL AND ack->>'poliza_id' IS NOT NULL)
    THEN RAISE EXCEPTION 'Candidate altered the ledger link'; END IF;
  IF current_setting('puente_test.exceptions',true)='on' THEN
    SELECT md5(string_agg(q::text,'' ORDER BY id)) INTO before_proposals FROM lc_proposals q WHERE company_id=co;
    -- One blocked movement per available month. No inferred link and no accounting action.
    FOR item IN SELECT DISTINCT ON (left(data->>'date',7)) * FROM lc_proposals
      WHERE company_id=co AND status='blocked' ORDER BY left(data->>'date',7),id LOOP
      PERFORM public.lc_exception_update(co,item.id,0,'take',NULL,NULL,item.version,item.updated_at,'origin');
      PERFORM public.lc_exception_update(co,item.id,1,'ready',NULL,NULL,item.version,item.updated_at,'origin');
      IF jsonb_array_length(public.lc_exception_history(co,item.id))<>2 THEN RAISE EXCEPTION 'Incomplete history'; END IF;
      reviewed:=reviewed+1;
    END LOOP;
    IF reviewed=0 OR jsonb_array_length(public.lc_exception_list(co)->'rows')<>reviewed
      OR before_proposals IS DISTINCT FROM (SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM lc_proposals q WHERE company_id=co)
      THEN RAISE EXCEPTION 'Incorrect exception list or changed proposals'; END IF;
  END IF;
  IF current_setting('puente_test.closing',true)='on' THEN
    IF EXISTS (SELECT FROM public.polizas j WHERE j.company_id=co
        AND public.lc_posting_day(j.fecha,j.ejercicio,j.periodo) IS DISTINCT FROM (j.fecha AT TIME ZONE 'UTC')::date)
      THEN RAISE EXCEPTION 'Civil date of imported journal shifted'; END IF;
    FOR m IN 1..12 LOOP
      as_of:=least((make_date(2026,m,1)+interval '1 month - 1 day')::date,
        (statement_timestamp() AT TIME ZONE 'America/Mexico_City')::date);
      IF extract(month FROM as_of)<>m THEN RAISE EXCEPTION 'Test month is not available'; END IF;
      closing:=public.lc_monthly_close(co,as_of);
      IF closing->'origin' IS DISTINCT FROM 'null'::jsonb OR closing->'difference' IS DISTINCT FROM 'null'::jsonb
        OR closing->'actual' IS DISTINCT FROM (public.lc_balances(co,as_of)-'accounts')
        OR (closing->'coverage'->>'pending')::int+(closing->'coverage'->>'blocked')::int+
           (closing->'coverage'->>'rejected')::int<>(SELECT count(*) FROM public.lc_closing_exceptions
              WHERE company_id=co AND day<=as_of::text)
        THEN RAISE EXCEPTION 'Unverified monthly balances in month %',m; END IF;
      cutoffs:=cutoffs+1;
    END LOOP;
    IF EXISTS (SELECT FROM public.lc_monthly_snapshots WHERE company_id=co)
      THEN RAISE EXCEPTION 'Reading created a snapshot'; END IF;
  END IF;
  SELECT fingerprint INTO after_run FROM ledger;
  IF base IS DISTINCT FROM after_run THEN RAISE EXCEPTION 'Ledger drift'; END IF;
  CREATE TEMP TABLE result AS SELECT jsonb_build_object('events',n,'annual',monthly,'uniqueUuids',report->'uniqueUuids',
    'moneyHeld',(SELECT count(*) FROM first_pass WHERE event->>'kind' IN ('receipt','payment')
      AND event->>'source' NOT LIKE 'opening:%'),
    'openingsHeld',(SELECT count(*) FROM first_pass WHERE event->>'source' LIKE 'opening:%'),
    'bankLines',(SELECT count(*) FROM poliza_movements WHERE account_id=co||'102'),
    'journals',(SELECT count(*) FROM polizas WHERE company_id=co),
    'candidatesInInput',(SELECT count(*) FROM requests WHERE candidate IS NOT NULL),
    'candidateConfirmedBySnapshot',(SELECT count(*) FROM requests r WHERE r.candidate IS NOT NULL AND
      r.candidate=ANY(public.lc_history_candidates(co,company_rfc,r.event->>'kind',r.event->'data'))),
    'trash',(SELECT count(*) FROM requests WHERE trash),
    'possibleLinks',(SELECT count(*) FROM first_pass WHERE expected),
    'heldForRate',(SELECT count(*) FROM first_pass f JOIN cfdi_documents d
      ON d.company_id=co AND d.uuid=f.event->'data'->>'uuid'
      WHERE expected AND ack->>'status'<>'linked' AND f.event->>'kind'='rep'
        AND d.moneda='MXN' AND f.event->'data'->>'currency'='USD' AND f.event->'data'->>'rate' IS NULL),
    'acceptedOrigin',(SELECT count(*) FROM requests WHERE confirmed),
    'sharedWithActive',(SELECT count(*) FROM requests c WHERE c.trash AND EXISTS(
      SELECT FROM requests a WHERE a.event->'data'->>'state'='active'
        AND a.event->'data'->>'uuid'=c.event->'data'->>'uuid')) ,
    'replays',10,'ledgerUnchanged',true,'counts',report->'counts') ||
    jsonb_strip_nulls(jsonb_build_object('testedCases',nullif(reviewed,0),'testedCutoffs',nullif(cutoffs,0))) AS summary;
END $test$;
SELECT summary FROM result;
ROLLBACK;
