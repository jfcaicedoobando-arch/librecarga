-- Direct approved journals are fixtures for the native ledger, not approvals by the bridge.
CREATE TEMP TABLE chart(code text, account_type text, nature text);
INSERT INTO chart VALUES
  ('102-01','ACTIVO','DEUDORA'),('102-02','ACTIVO','DEUDORA'),('105-01','ACTIVO','DEUDORA'),
  ('201-MXN','PASIVO','ACREEDORA'),('201-USD','PASIVO','ACREEDORA'),('201-EUR','PASIVO','ACREEDORA'),
  ('118-01','ACTIVO','DEUDORA'),('208-01','PASIVO','ACREEDORA'),('301-01','CAPITAL','ACREEDORA'),
  ('401-01','INGRESOS','ACREEDORA'),('501-01','COSTOS','DEUDORA'),('501-90','COSTOS','DEUDORA'),
  ('205-90','PASIVO','ACREEDORA');
DO $seed$
DECLARE
  actor uuid:=gen_random_uuid(); co text:='ctrl_TEST_ORG';
BEGIN
  INSERT INTO auth.users(id,email) VALUES(actor,actor||'@example.test');
  INSERT INTO organizations(id,name,owner_user_id) VALUES(co,'Control anual local',actor);
  INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
    VALUES(co,actor,co,'Control anual local','XAXX010101001','601','64000');
  INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,initial_balance)
    SELECT co||code,co,code,code,account_type,nature,3,true,left(code,3)||'.01',0 FROM chart;
END $seed$;

CREATE TEMP TABLE entries(ref text, booked date, code text, mxn numeric, nominal numeric, rate numeric);
INSERT INTO entries
  SELECT ref,greatest(issued,DATE '2026-01-01'),account,amount,foreign_amount,CASE WHEN foreign_amount IS NOT NULL THEN rate END
  FROM docs CROSS JOIN LATERAL (VALUES
    (CASE WHEN tag='sale' THEN '105-01' ELSE '201-'||unit END,
      CASE WHEN tag='sale' THEN gross ELSE -gross*rate END,CASE WHEN unit<>'MXN' THEN -gross END),
    (CASE WHEN m=0 THEN '301-01' WHEN tag='sale' THEN '401-01' ELSE '501-01' END,
      (CASE WHEN tag='sale' THEN -1 ELSE 1 END)*rate*CASE WHEN m=0 THEN gross ELSE base END, NULL),
    (CASE WHEN tag='sale' THEN '208-01' ELSE '118-01' END,
      CASE WHEN m=0 THEN 0 ELSE (CASE WHEN tag='sale' THEN -1 ELSE 1 END)*base*vat END, NULL)
  ) AS side(account,amount,foreign_amount) WHERE amount<>0;
INSERT INTO entries
  SELECT p.ref||'-'||paid,paid,account,amount,original,CASE WHEN original IS NOT NULL THEN rate END
  FROM payments p CROSS JOIN LATERAL (VALUES
    (bank,CASE WHEN tag='sale' THEN mxn ELSE -mxn END,NULL),
    (CASE WHEN tag='sale' THEN '105-01' ELSE '201-'||unit END,CASE WHEN tag='sale' THEN -mxn ELSE mxn END,
      CASE WHEN unit<>'MXN' THEN nominal END)
  ) AS side(account,amount,original);
INSERT INTO entries(ref,booked,code,mxn) VALUES
  ('open-bank','2026-01-01','102-01',15000),('open-bank','2026-01-01','301-01',-15000),
  ('august-bank','2026-08-10','102-02',4000),('august-bank','2026-08-10','301-01',-4000),
  ('lp-only','2026-09-13','501-90',71.25),('lp-only','2026-09-13','205-90',-71.25);

CREATE FUNCTION pg_temp.record_journals() RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE co text:='ctrl_TEST_ORG';
BEGIN
  INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,origin,review_status)
    SELECT co||ref,co,'DIARIO',row_number() OVER (ORDER BY booked,ref)+
      (SELECT count(*) FROM polizas WHERE company_id=co),booked+time '15:00',2026,extract(month FROM booked),
      ref,'MANUAL','APROBADA' FROM entries GROUP BY ref,booked;
  INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,referencia,cargo_me,abono_me,tipo_cambio)
    SELECT gen_random_uuid()::text,co||ref,co||code,code,code,greatest(0,mxn),greatest(0,-mxn),ref,
      CASE WHEN nominal IS NOT NULL THEN greatest(0,nominal) END,
      CASE WHEN nominal IS NOT NULL THEN greatest(0,-nominal) END,rate FROM entries;
  IF EXISTS (SELECT FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id=co
    GROUP BY p.id HAVING sum(m.cargo-m.abono)<>0 OR count(*)<2)
    THEN RAISE EXCEPTION 'Invalid synthetic journal'; END IF;
  TRUNCATE pg_temp.entries;
END $fn$;
DO $$BEGIN PERFORM pg_temp.record_journals(); END$$;
SET CONSTRAINTS ALL IMMEDIATE;

CREATE TEMP VIEW measured AS
SELECT jsonb_agg(jsonb_build_object('date',cutoff,'metrics',balances-'accounts',
  'aux',jsonb_strip_nulls(jsonb_build_object(
    '102-01',balances->'accounts'->'ctrl_TEST_ORG102-01',
    '102-02',CASE WHEN cutoff>=DATE '2026-08-10' OR (balances->'accounts'->>'ctrl_TEST_ORG102-02')::numeric<>0
      THEN balances->'accounts'->'ctrl_TEST_ORG102-02' END)),
  'taxSales',tax_sales,'taxPurchases',tax_purchases,'usd',usd,'eur',eur,
  'trialDebit',dr,'trialCredit',cr,'journals',journals,'exclusive',exclusive
) ORDER BY cutoff) AS result
FROM periods
CROSS JOIN LATERAL (SELECT lc_balances('ctrl_TEST_ORG',cutoff) AS balances OFFSET 0) b
CROSS JOIN LATERAL (
  SELECT sum(m.cargo) dr,sum(m.abono) cr,count(DISTINCT p.id) journals,
    coalesce(sum(m.abono-m.cargo) FILTER(WHERE m.account_code='208-01' AND p.fecha::date>=start_day),0) tax_sales,
    coalesce(sum(m.cargo-m.abono) FILTER(WHERE m.account_code='118-01' AND p.fecha::date>=start_day),0) tax_purchases,
    coalesce(sum(m.abono_me-m.cargo_me) FILTER(WHERE m.account_code='201-USD'),0) usd,
    coalesce(sum(m.abono_me-m.cargo_me) FILTER(WHERE m.account_code='201-EUR'),0) eur,
    coalesce(sum(m.cargo-m.abono) FILTER(WHERE p.id='ctrl_TEST_ORGlp-only'
      AND m.account_code='501-90' AND p.fecha::date>=start_day),0) exclusive
  FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id
  WHERE p.company_id='ctrl_TEST_ORG' AND p.fecha::date<=cutoff
) native;
SELECT result FROM measured;

-- Misstatements hit every metric. In September a missing cost of 71.25
-- exactly offsets the legitimate LP-only journal, hiding the net error.
SAVEPOINT induce;
INSERT INTO entries(ref,booked,code,mxn) VALUES
  ('wrong-sale','2026-02-14','105-01',0.01),('wrong-sale','2026-02-14','401-01',-0.01),
  ('wrong-payment','2026-08-14','201-MXN',19),('wrong-payment','2026-08-14','102-02',-19),
  ('wrong-cost','2026-09-13','501-01',-71.25),('wrong-cost','2026-09-13','205-90',71.25);
DO $$BEGIN PERFORM pg_temp.record_journals(); END$$;
SELECT result FROM measured;
ROLLBACK TO SAVEPOINT induce;
SELECT result FROM measured;
