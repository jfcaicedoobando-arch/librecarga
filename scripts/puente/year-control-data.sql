-- Shared synthetic business terms only, no expected ledger amounts.
CREATE TEMP TABLE periods AS
SELECT m,make_date(2026,m,1) AS start_day,
  CASE WHEN m=12 THEN DATE '2026-12-11'
       ELSE (make_date(2026,m,1)+INTERVAL '1 month - 1 day')::date END AS cutoff
FROM generate_series(1,12) m;
CREATE TEMP TABLE docs AS
SELECT m,start_day + n AS issued,tag||m AS ref,tag,
  CASE WHEN tag='sale' THEN 1000+13*m ELSE 500+7*m END::numeric AS base,
  'MXN'::text AS unit,1::numeric AS rate,0.16::numeric AS vat
FROM periods CROSS JOIN (VALUES ('sale',4),('purchase',5)) AS x(tag,n)
UNION ALL VALUES
  (0,DATE '2025-12-19','sale0','sale',400,'MXN',1,0.16),
  (0,DATE '2025-12-20','purchase0','purchase',200,'MXN',1,0.16),
  (5,DATE '2026-05-08','eur','purchase',40,'EUR',20,0)
UNION ALL SELECT 0,DATE '2025-12-21','usd'||i,'purchase',60,'USD',18.50,0 FROM generate_series(1,6) i;
ALTER TABLE docs ADD COLUMN id uuid DEFAULT gen_random_uuid();
ALTER TABLE docs ADD COLUMN gross numeric GENERATED ALWAYS AS (base*(1+vat)) STORED;

-- First half in the month of issue and remainder next month. The December
-- 18/19 entries are after the cut and must not leak back into December 11.
CREATE TEMP TABLE payments AS
SELECT d.ref,d.tag,d.id AS invoice,p.start_day + CASE WHEN d.tag='sale' THEN 7 ELSE 8 END AS paid,
  round(d.gross / CASE WHEN d.m=0 THEN 1 ELSE 2 END,2) AS nominal,d.rate,d.unit
FROM docs d JOIN periods p ON p.m=d.m+1 WHERE d.unit='MXN'
UNION ALL
SELECT d.ref,d.tag,d.id,p.start_day + CASE WHEN d.tag='sale' THEN 17 ELSE 18 END,
  round(d.gross/2,2),d.rate,d.unit
FROM docs d JOIN periods p ON p.m=d.m WHERE d.unit='MXN'
UNION ALL
SELECT ref,tag,id,DATE '2026-09-17',20,rate,unit FROM docs WHERE ref='usd1';
ALTER TABLE payments ADD COLUMN bank text GENERATED ALWAYS AS
  (CASE WHEN paid>=DATE '2026-08-10' THEN '102-02' ELSE '102-01' END) STORED;
ALTER TABLE payments ADD COLUMN mxn numeric GENERATED ALWAYS AS (round(nominal*rate,2)) STORED;
ALTER TABLE payments ADD COLUMN id uuid DEFAULT gen_random_uuid();

-- Additional cuts stay out of the 12-month result and do not create invoices.
INSERT INTO periods VALUES
  (1,'2026-01-01','2026-01-01'),
  (8,'2026-08-01','2026-08-09'),
  (8,'2026-08-01','2026-08-10'),
  (12,'2026-12-01','2026-12-31');
