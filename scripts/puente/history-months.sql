-- Disposable lab only. Reconstruct the financial source view from the masked
-- projection. All read, seed, retry and claim logic below is the installed code.
BEGIN;
SET LOCAL lock_timeout='4s';
SET LOCAL statement_timeout='150s';
SET LOCAL ROLE postgres;
CREATE TEMP TABLE snapshot AS SELECT gen_random_uuid() AS tenant, MASKED_INPUT AS data;
INSERT INTO public.organizations(id,nombre) SELECT tenant,'Histórico local' FROM snapshot;
INSERT INTO public.cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
  SELECT id,tenant,id::text,'BBVA',cur::public.moneda,a,d FROM snapshot,
    jsonb_to_recordset(data->'items') x(id uuid,kind text,cur text,a numeric,d date)
  WHERE kind='opening';
INSERT INTO public.lp_connections(org,company,rfc,cutoff,state)
  SELECT tenant,'hist_local','AAA010101AAA','2026-01-01','paused' FROM snapshot;
-- Use a separate staging table, never write operational rows from inferred relations.
CREATE TABLE public.history_replay_fixture AS
SELECT tenant AS organization_id,
  CASE kind WHEN 'opening' THEN 'receipt' WHEN 'statement' THEN 'receipt'
    WHEN 'rep_supplier' THEN 'rep' ELSE kind END AS kind,id,
  CASE kind WHEN 'opening' THEN 'opening' WHEN 'statement' THEN 'bank'
    WHEN 'rep_supplier' THEN 'supplier' ELSE '' END AS variant,
  d AS day,cur AS currency,a AS amount,
  CASE WHEN cur='MXN' THEN 1::numeric WHEN NOT coalesce(blocked_tc,false) THEN rate END AS doc_rate,
  coalesce(ref,id::text) AS reference,state,
  jsonb_strip_nulls(jsonb_build_object('uuid',u,'foreign',foreign_doc,'rfc','CCC010101CC1',
    'fiscalCancellationConfirmed',confirmed,'bankId',CASE WHEN kind='opening' THEN id END,
    'category',CASE kind WHEN 'opening' THEN 'apertura_bancaria' WHEN 'statement' THEN 'banco_sin_aplicacion' END)) AS details
FROM snapshot,jsonb_to_recordset(data->'items') AS t(id uuid,kind text,d date,cur text,a numeric,
  u text,ref text,state text,foreign_doc boolean,blocked_tc boolean,confirmed boolean,rate numeric);
CREATE UNIQUE INDEX history_replay_identity ON public.history_replay_fixture(organization_id,kind,id,variant);
ANALYZE public.history_replay_fixture;
CREATE OR REPLACE VIEW public.lp_financial_sources AS SELECT * FROM public.history_replay_fixture;
CREATE TEMP TABLE totals(m date, n int, ready int, review int, cancelled int, unchanged int);
DO $test$
DECLARE
  tenant_id uuid:=(SELECT tenant FROM snapshot);
  first_day date:='2026-01-01';
  current_month date;
  previous_month date;
  preview jsonb;
  generated jsonb;
  expected int;
  before_rows bigint;
  selected_count int;
BEGIN
  FOR i IN 1..12 LOOP
    current_month:=make_date(2026,i,1);
    SELECT count(*) INTO expected FROM public.history_replay_fixture
      WHERE day>=current_month AND day<current_month+interval '1 month';
    SELECT count(*) INTO before_rows FROM public.lp_outbox WHERE org=tenant_id;
    preview:=public.lp_history_preview(tenant_id,first_day,current_month);
    IF (preview->>'total')::int<>expected OR (preview->>'newEvents')::int<>expected
      OR (preview->>'ready')::int+(preview->>'review')::int+(preview->>'cancelled')::int<>expected
      OR before_rows<>(SELECT count(*) FROM public.lp_outbox WHERE org=tenant_id)
    THEN RAISE EXCEPTION 'Month % expected % got %',i,expected,preview; END IF;
    generated:=public.lp_prepare_history(tenant_id,first_day,current_month,previous_month);
    IF generated<>preview THEN RAISE EXCEPTION 'Preview drift in month %',i; END IF;
    generated:=public.lp_prepare_history(tenant_id,first_day,current_month,current_month);
    IF (generated->>'newEvents')::int<>0 OR (generated->>'queued')::int<>expected
      OR expected<>(SELECT count(*) FROM public.lp_outbox WHERE org=tenant_id AND history_month=current_month)
      OR before_rows+expected<>(SELECT count(*) FROM public.lp_outbox WHERE org=tenant_id)
    THEN RAISE EXCEPTION 'Replay drift in month %',i; END IF;
    -- Only the selected month is tagged. The next batch clears the tag.
    IF EXISTS (
      SELECT FROM public.cuentas_bancarias b
      LEFT JOIN public.lp_outbox q ON q.org=b.organization_id AND q.source='opening:'||b.id
      WHERE b.organization_id=tenant_id AND date_trunc('month',b.fecha_saldo_inicial)::date=current_month
        AND (q.history_month IS DISTINCT FROM current_month
          OR (public.lp_source(q.org,q.kind,q.source,first_day)->>'openAmount')::numeric IS DISTINCT FROM abs(b.saldo_inicial))
    ) THEN RAISE EXCEPTION 'Opening in the wrong month or with a different balance'; END IF;
    UPDATE public.lp_connections SET state='active' WHERE org=tenant_id;
    SELECT count(*) INTO selected_count FROM public.lp_claim(tenant_id);
    IF selected_count<>least(20,expected) OR EXISTS(SELECT FROM public.lp_outbox q
        WHERE org=tenant_id AND status='sending' AND history_month IS DISTINCT FROM current_month)
    THEN RAISE EXCEPTION 'Claim escaped month %',i; END IF;
    UPDATE public.lp_connections SET state='paused' WHERE org=tenant_id;
    UPDATE public.lp_outbox SET status='retry',next_attempt=now() WHERE org=tenant_id AND status='sending';
    INSERT INTO totals VALUES(current_month,expected,(preview->>'ready')::int,(preview->>'review')::int,
      (preview->>'cancelled')::int,(generated->>'queued')::int);
    previous_month:=current_month;
  END LOOP;
  generated:=public.lp_prepare_history(tenant_id,first_day,NULL,previous_month);
  IF (generated->>'count')::int<>(SELECT sum(n) FROM totals) OR
     (SELECT count(*) FROM public.lp_outbox WHERE org=tenant_id)<>(SELECT sum(n) FROM totals)
     OR EXISTS(SELECT FROM public.history_replay_fixture f LEFT JOIN public.lp_outbox q ON q.org=tenant_id
       AND f.kind=q.kind AND q.source=CASE WHEN f.variant='' THEN f.id::text ELSE f.variant||':'||f.id END WHERE q.id IS NULL)
  THEN RAISE EXCEPTION 'Annual seed differs from the union of monthly batches'; END IF;
END $test$;
-- Only the claims deliberately interrupted above are marked for retry.
-- They exercise paging and ownership; they are not incidents observed in a customer's queue.
DO $cases$
DECLARE
  t uuid:=(SELECT tenant FROM snapshot);
  actor uuid:=gen_random_uuid();
  pending int;
  payload jsonb;
  picked jsonb;
  before_queue text;
BEGIN
  IF current_setting('puente_test.exceptions',true) IS DISTINCT FROM 'on' THEN RETURN; END IF;
  INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(actor,actor||'@example.test','{"skip_auto_org":true}');
  INSERT INTO public.organization_members(organization_id,user_id,role) VALUES(t,actor,'contador');
  INSERT INTO public.user_roles(user_id,role) VALUES(actor,'contador') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
  INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES(t,'empresa','rfc','"AAA010101AAA"')
    ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
  SELECT count(*) FILTER(WHERE status='retry'),md5(string_agg(q::text,'' ORDER BY id))
    INTO pending,before_queue FROM public.lp_outbox q WHERE org=t;
  CREATE TEMP TABLE seen(event_id uuid PRIMARY KEY);
  FOR i IN 0..(pending-1)/25 LOOP
    payload:=public.lp_exceptions(t,actor,jsonb_build_object('status','retry','page',i));
    IF (payload->>'total')::int<>pending THEN RAISE EXCEPTION 'Incorrect retry count'; END IF;
    INSERT INTO seen SELECT (r->>'id')::uuid FROM jsonb_array_elements(payload->'rows') r;
    picked:=coalesce(picked,payload->'rows'->0);
  END LOOP;
  IF pending=0 OR (SELECT count(*) FROM seen)<>pending THEN RAISE EXCEPTION 'Lost retry page'; END IF;
  PERFORM public.lp_exception_action(t,actor,(picked->>'id')::uuid,(picked->>'revision')::int,'take');
  IF (public.lp_exceptions(t,actor,'{"owner":"mine"}')->>'total')::int<>1
    OR (public.lp_exceptions(t,actor,'{"owner":"none","status":"retry"}')->>'total')::int<>pending-1
    OR before_queue IS DISTINCT FROM (SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM public.lp_outbox q WHERE org=t)
    THEN RAISE EXCEPTION 'Assignment changed delivery or leaked cases'; END IF;
  PERFORM set_config('puente_test.cases',pending::text,true);
END $cases$;
-- The masked view has no underlying ERP documents or XML. A monthly balance alone
-- cannot attest coverage. Read each date on the same snapshot, without claiming it.
DO $closing$
DECLARE
  t uuid:=(SELECT tenant FROM snapshot);
  as_of date;
  report jsonb;
  prior text;
BEGIN
  IF current_setting('puente_test.closing',true) IS DISTINCT FROM 'on' THEN RETURN; END IF;
  SELECT md5(string_agg(q::text,'' ORDER BY id)) INTO prior FROM public.lp_outbox q WHERE org=t;
  FOR i IN 1..12 LOOP
    as_of:=least((make_date(2026,i,1)+interval '1 month - 1 day')::date,public.fecha_negocio_mx());
    IF extract(month FROM as_of)<>i THEN RAISE EXCEPTION 'Test month is not available'; END IF;
    report:=public.lp_closing_summary(t,as_of);
    IF report->'expected' IS DISTINCT FROM public.lp_balances(t,as_of) OR
       (report->>'sources')::int<=0 OR (report->>'covered')::int<>0 OR
       (report->>'sources')::int<>(report->>'unacknowledged')::int+(report->>'incomplete')::int
      THEN RAISE EXCEPTION 'False reconciliation for the masked month %',i; END IF;
  END LOOP;
  IF prior IS DISTINCT FROM (SELECT md5(string_agg(q::text,'' ORDER BY id)) FROM public.lp_outbox q WHERE org=t)
    THEN RAISE EXCEPTION 'The monthly dashboard altered delivery'; END IF;
  PERFORM set_config('puente_test.cutoffs','12',true);
END $closing$;
-- Replay the same year after the payloads were frozen. "pending" is only
-- a simulated transport receipt. This exercise never approves a journal.
DO $annual$
DECLARE
  t uuid:=(SELECT tenant FROM snapshot);
  cutoff_day date:='2026-01-01';
  batch uuid[];
  prior_month date;
  item record;
  result jsonb;
  report jsonb:='[]';
  stable_count int;
  retries int;
BEGIN
  IF current_setting('puente_test.annual',true) IS DISTINCT FROM 'on' THEN RETURN; END IF;
  -- Calendar and identities come from the masked projection, independently of
  -- lp_history_month. Keep the deliberately interrupted deliveries as retries.
  CREATE TEMP TABLE annual_keys AS
    SELECT date_trunc('month',f.day::timestamp)::date AS m,f.kind,
      CASE WHEN f.variant='' THEN f.id::text ELSE f.variant||':'||f.id END AS source
    FROM public.history_replay_fixture f WHERE f.organization_id=t;
  CREATE UNIQUE INDEX annual_key ON annual_keys(kind,source);
  CREATE TEMP TABLE interrupted AS SELECT id FROM public.lp_outbox WHERE org=t AND status='retry';

  UPDATE public.lp_connections SET state='active' WHERE org=t;
  LOOP
    SELECT array_agg(id) INTO batch FROM public.lp_claim(t);
    EXIT WHEN batch IS NULL;
    -- Edge enriches source data before sending. Make payload equality alone
    -- insufficient to pass: the original source fingerprint must be retained.
    UPDATE public.lp_outbox q SET payload=public.lp_source(t,q.kind,q.source,cutoff_day)||'{"maskedEnvelope":true}'
      WHERE org=t AND id=ANY(batch) AND status='sending' AND payload IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Repeated or invalid annual claim'; END IF;
  END LOOP;
  UPDATE public.lp_connections SET state='paused' WHERE org=t;
  UPDATE public.lp_outbox SET status='retry',next_attempt=now() WHERE org=t AND id IN (SELECT id FROM interrupted);
  PERFORM public.lp_ack(t,coalesce((SELECT jsonb_agg(jsonb_build_object('event_id',id,'seq',version,'status','pending'))
    FROM public.lp_outbox WHERE org=t AND status='sending'),'[]'));
  CREATE TEMP TABLE frozen AS
    SELECT k.m,q.id,q.kind,q.source,q.status,q.source_digest,to_jsonb(q)-'history_month' AS original
    FROM annual_keys k JOIN public.lp_outbox q ON q.org=t AND q.kind=k.kind AND q.source=k.source
      AND public.lp_history_month(cutoff_day,q.payload)=k.m;
  CREATE UNIQUE INDEX frozen_key ON frozen(kind,source);
  IF (SELECT count(*) FROM frozen)<>(SELECT count(*) FROM annual_keys)
    OR EXISTS (SELECT FROM frozen WHERE source_digest IS NULL OR
      status IS DISTINCT FROM CASE WHEN id IN (SELECT id FROM interrupted) THEN 'retry' ELSE 'pending' END)
    THEN RAISE EXCEPTION 'Missing annual fingerprint or simulated receipt'; END IF;

  FOR item IN SELECT * FROM totals ORDER BY m LOOP
    SELECT count(*),count(*) FILTER(WHERE status='retry') INTO stable_count,retries FROM frozen f
      WHERE m=item.m AND f.source_digest=public.lp_source_digest(public.lp_source(t,f.kind,f.source,cutoff_day));
    result:=public.lp_history_preview(t,cutoff_day,item.m);
    IF stable_count<>item.n OR NOT result @> jsonb_build_object('total',item.n,'ready',item.ready,
      'review',item.review,'cancelled',item.cancelled,'newEvents',0,'queued',retries,'unchanged',item.n-retries)
      THEN RAISE EXCEPTION 'Annual reread differs for %',item.m; END IF;
    IF public.lp_prepare_history(t,cutoff_day,item.m,prior_month) IS DISTINCT FROM result
      THEN RAISE EXCEPTION 'Preparation drift in month %',item.m; END IF;
    IF EXISTS (SELECT FROM frozen f JOIN public.lp_outbox q ON q.id=f.id
        WHERE f.status='retry' AND q.history_month IS DISTINCT FROM CASE WHEN f.m=item.m THEN item.m END)
      THEN RAISE EXCEPTION 'Unexpected delivery in month %',item.m; END IF;
    -- The batch tag is intentionally mutable. All other fields, including
    -- attempts, event ID, version, receipt sequence and payload, must survive.
    IF (SELECT count(*) FROM public.lp_outbox WHERE org=t)<>(SELECT count(*) FROM frozen)
      OR EXISTS (SELECT FROM frozen f LEFT JOIN public.lp_outbox q ON q.id=f.id
        WHERE (to_jsonb(q)-'history_month') IS DISTINCT FROM f.original)
      THEN RAISE EXCEPTION 'Annual reread altered delivery in %',item.m; END IF;
    report:=report||jsonb_build_object('month',extract(month FROM item.m)::int,'sources',item.n,
      'ready',item.ready,'review',item.review,'cancelled',item.cancelled,'stable',stable_count,
      'unchanged',result->'unchanged','retry',retries,'openings',result->'openings','newEvents',result->'newEvents');
    prior_month:=item.m;
  END LOOP;
  PERFORM set_config('puente_test.annual_months',report::text,true);
END $annual$;
SELECT jsonb_build_object('months',count(*),'sources',sum(n),'ready',sum(ready),'review',sum(review),
  'cancelled',sum(cancelled),'stable',sum(unchanged),'byMonth',json_agg(n ORDER BY m)) ||
  jsonb_strip_nulls(jsonb_build_object('testedCases',current_setting('puente_test.cases',true)::int,
    'testedCutoffs',current_setting('puente_test.cutoffs',true)::int,
    'annualMonths',current_setting('puente_test.annual_months',true)::jsonb)) FROM totals;
ROLLBACK;
