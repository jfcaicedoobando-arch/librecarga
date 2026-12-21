// Independent as-of rehearsals. Replay in a restored database for each window.
// Feed the same masked projection as year-masked.mjs on stdin.
import assert from "node:assert/strict";
import { reviewPair } from "./local-review-pair.mjs";
import { sql } from "./local-docker.mjs";
import { withRestoredDatabase } from "./year-masked-restore.mjs";
import { inputSql, labOnly, ledger, loadProjection, snapshot } from "./year-masked-source.mjs";

labOnly();
const { events, archive } = loadProjection();
const copies = sql(
  "lp",
  `SELECT company_id FROM lc_proposals WHERE company_id LIKE 'batch_%'
 GROUP BY company_id HAVING count(*)=${events.length} ORDER BY max(created_at) DESC LIMIT 2`,
).split("\n");
assert.equal(copies.length, 2);
function monthly(company, query = (text) => sql("lp", text)) {
  assert.match(company, /^batch_[0-9a-f]{8}-[0-9a-f]{3}$/);
  return JSON.parse(query(`WITH receipts AS (
  SELECT left(data->>'date',7) AS month,count(*) AS received,
    count(*) FILTER (WHERE status='linked') AS linked,count(*) FILTER (WHERE status='pending') AS pending,
    count(*) FILTER (WHERE status='blocked') AS blocked,
    count(*) FILTER (WHERE status='blocked' AND kind IN ('receipt','payment')) AS bank,
    count(*) FILTER (WHERE status='blocked' AND kind LIKE 'accrual%') AS accrual
  FROM lc_proposals WHERE company_id='${company}' GROUP BY 1
 ), ledger AS (
 SELECT to_char(p.fecha,'YYYY-MM') AS month,count(distinct p.id) AS journals,count(*) AS lines,
  sum(cargo) AS debit,sum(abono) AS credit,
  sum(CASE WHEN account_code='105.01' THEN cargo-abono ELSE 0 END) AS ar,
  sum(CASE WHEN account_code='201.01' THEN abono-cargo ELSE 0 END) AS ap,
  sum(CASE WHEN account_code='102.01' THEN cargo-abono ELSE 0 END) AS cash,
  sum(CASE WHEN account_code IN ('401.01','402.01') THEN abono-cargo ELSE 0 END) AS revenue,
  sum(CASE WHEN account_code='501.01' THEN cargo-abono ELSE 0 END) AS costs
 FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${company}' GROUP BY 1
 ), years AS (
 SELECT *,sum(ar) OVER w AS cxc,sum(ap) OVER w AS cxp,sum(cash) OVER w AS banks
 FROM ledger JOIN receipts USING(month) WINDOW w AS (ORDER BY month)
 ) SELECT json_agg(years ORDER BY month) FROM years`));
}
const cuts = monthly(copies[0]);
assert.deepEqual(cuts, monthly(copies[1]));
assert.equal(cuts.length, 12);
for (const row of cuts) {
  assert.equal(row.linked + row.pending + row.blocked, row.received);
  assert.equal(row.debit, row.credit);
  assert.equal(events.filter((x) => x.month === row.month).length, row.received);
}
const windows = [], pairs = [];
for (const end of ["2026-01", "2026-08", "2026-12"]) {
  const { org, company, check, rpc, cutoff, count } = await reviewPair("batch_");
  await check("connect", { code: await rpc("lc_issue_code"), cutoff });
  await check("resume", { historyMonth: null, cutoff });
  const atCut = (x) => x.d.slice(0, 7) <= end;
  const journals = archive.journals.filter(atCut);
  const ids = new Set(journals.map((p) => p.id));
  const lines = archive.lines.filter((x) => ids.has(x.p));
  const docs = archive.docs.filter(atCut).map((x) => ids.has(x.p) ? x : { ...x, p: null });
  const items = events.filter((x) => x.month <= end).sort((a, b) =>
    a.month.localeCompare(b.month) || a.priority - b.priority || a.data.date.localeCompare(b.data.date)
  );
  const before = ledger(company);
  await check("pause");
  pairs.push({ end, org, company, count, before, items, journals, lines, docs });
}
for (const { end, org, company, count, before, items, journals, lines, docs } of pairs) {
  const batch = withRestoredDatabase("lc", company, (query) =>
    query(`BEGIN;
   INSERT INTO lp_outbox(org,kind,source,payload) SELECT '${org}',kind,source,data
    FROM jsonb_to_recordset(${inputSql(items)}) x(kind text,source text,data jsonb);
   SELECT jsonb_agg(jsonb_build_object('org',org,'id',id,'version',version,'kind',kind,'source',source,'data',payload) ORDER BY version)
    FROM lp_outbox WHERE org='${org}'; ROLLBACK;`));
  assert.equal(sql("lc", `SELECT count(*) FROM lp_outbox WHERE org='${org}'`), "0");
  const messages = JSON.parse(batch);
  assert.equal(messages.length, items.length);
  withRestoredDatabase("lp", company, (query) => {
    query(snapshot(company, { journals, lines, docs }));
    query(
      "ANALYZE polizas; ANALYZE poliza_movements; ANALYZE cfdi_documents; ANALYZE lc_proposals; ANALYZE poliza_cfdis;",
    );
    const chunks = Array.from({ length: Math.ceil(messages.length / 25) }, (_, i) => `
   DO $local$
    DECLARE msg jsonb; h text;
    BEGIN
      SELECT token_hash INTO STRICT h FROM lc_links WHERE company_id='${company}' AND active;
      FOR msg IN SELECT value FROM staged WHERE ordinality BETWEEN ${i * 25 + 1} AND ${
      (i + 1) * 25
    } ORDER BY ordinality LOOP
       PERFORM lc_receive(h,msg);
      END LOOP;
    END $local$;`).join("\n");
    const status = JSON.parse(query(`
   CREATE TEMP TABLE staged AS SELECT value,ordinality FROM jsonb_array_elements(${inputSql(messages)}) WITH ORDINALITY;
    ${chunks}
    SELECT jsonb_build_object('received',count(*),'linked',count(*) FILTER(WHERE status='linked'),
    'pending',count(*) FILTER(WHERE status='pending'),'blocked',count(*) FILTER(WHERE status='blocked'),
    'journals',(SELECT count(*) FROM polizas WHERE company_id='${company}'),
    'lines',(SELECT count(*) FROM poliza_movements m JOIN polizas p ON p.id=m.poliza_id WHERE p.company_id='${company}'))
    FROM lc_proposals WHERE company_id='${company}';`));
    assert.equal(count(), 0);
    assert.deepEqual(ledger(company), before);
    assert.equal(status.received, messages.length);
    assert.equal(status.received, status.linked + status.pending + status.blocked);
    assert.equal(status.journals, journals.length);
    assert.equal(status.lines, lines.length);
    assert.deepEqual(
      monthly(company, query),
      cuts.filter((c) => c.month <= end),
      "Cut changed when later source documents were excluded: " + end,
    );
    windows.push({ end, ...status, restored: true });
  });
}
console.log(JSON.stringify({ cuts, windows }));
