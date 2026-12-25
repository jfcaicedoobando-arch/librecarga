/** Full two-Edge replay of preassembled, masked outbox payloads. Local lab only.
 * The native history seed and per-document attachment checks run separately.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reviewPair } from "./local-review-pair.mjs";
import { sql } from "./local-docker.mjs";
import { inputSql, labOnly, ledger, loadProjection, seed } from "./year-masked-source.mjs";

labOnly();
const { events, archive } = loadProjection();
const ordered = [...events].sort((a, b) =>
  a.priority - b.priority || a.data.date.localeCompare(b.data.date) || a.source.localeCompare(b.source)
);
const months = Array.from({ length: 12 }, (_, i) => "2026-" + String(i + 1).padStart(2, "0"));
const byId = new Map(ordered.map((x) => [x.source, x]));
assert.equal(byId.size, ordered.length);
assert.ok(ordered.every((x) => months.includes(x.month)));
const outcome = ({ org, company }) => {
  const a = sql(
    "lc",
    `select json_object_agg(id,json_build_array(kind,source,version,status,poliza_id)) from lp_outbox where org='${org}'`,
  );
  const b = sql(
    "lp",
    `select json_object_agg(id,json_build_array(kind,source,version,status,poliza_id)) from lc_proposals where company_id='${company}'`,
  );
  const local = JSON.parse(a), remote = JSON.parse(b);
  assert.ok(
    Object.keys(local).length === Object.keys(remote).length &&
      Object.keys(local).every((id) => JSON.stringify(local[id]) === JSON.stringify(remote[id])),
    "Outbox/receipt mismatch",
  );
  return local;
};

async function replay(monthly) {
  const pair = await reviewPair("batch_");
  const { org, company, check, rpc, cutoff } = pair;
  seed(company, archive);
  const before = ledger(company);
  assert.equal(before.lines, archive.lines.length);
  assert.equal(before.journals, archive.journals.length);
  assert.equal(before.vault, archive.docs.length);
  assert.equal(before.unbalanced, 0);
  await check("connect", { code: await rpc("lc_issue_code"), cutoff });
  await check("resume", { historyMonth: null, cutoff });
  const mode = monthly ? "months" : "annual";
  console.log(JSON.stringify({ mode, initial: before }));
  let sent = 0;
  for (const period of monthly ? months : ["2026"]) {
    const items = ordered.filter((x) => x.month.startsWith(period));
    assert.ok(items.length);
    // Queue prepared envelopes as saved on a retry. A failed batch is never counted as delivered.
    sql(
      "lc",
      `INSERT INTO lp_outbox(org,kind,source,payload)
     SELECT '${org}',kind,source,data FROM jsonb_to_recordset(${inputSql(items)}) x(kind text,source text,data jsonb)`,
    );
    let count = 0;
    while (count < items.length) {
      const { failed, delivered } = await check("sync");
      if (failed || !delivered) {
        const issues = sql(
          "lc",
          `SELECT kind,status,left(reason,64),count(*) FROM lp_outbox WHERE org='${org}' AND status IN ('retry','failed','sending') GROUP BY 1,2,3 LIMIT 5`,
        );
        throw Error(
          "Delivery failed " + mode + " " + period + " " + JSON.stringify({ count, failed, delivered }) + " " + issues,
        );
      }
      count += delivered;
      if (!monthly && count % 400 === 0) console.log(JSON.stringify({ mode, count }));
    }
    sent += count;
    assert.equal(count, items.length);
    const delivered = sql(
      "lp",
      `SELECT count(*),count(distinct (kind,source,version)),count(*) FILTER(WHERE substring(data->>'date',1,7)>'${
        period.length === 4 ? "2026-12" : period
      }')
     FROM lc_proposals WHERE company_id='${company}'`,
    );
    assert.equal(delivered, sent + "|" + sent + "|0");
    assert.deepEqual(ledger(company), before);
    console.log(JSON.stringify({ mode, period, count, sent, balanced: true }));
  }
  await check("sync");
  await check("pause");
  const receipts = outcome(pair);
  assert.equal(Object.keys(receipts).length, ordered.length);
  const ids = Object.keys(receipts).sort();
  const result = {}, totals = {};
  for (const id of ids) {
    const [kind, source, version, status, poliza] = receipts[id];
    const x = byId.get(source);
    assert.equal(x.kind, kind);
    assert.ok(Number.isSafeInteger(version) && version > 0);
    assert.ok(["pending", "linked", "blocked", "superseded"].includes(status));
    if (x.bank || x.accrual) assert.equal(status, "blocked");
    if (status === "linked") {
      assert.ok(x.expected && poliza && x.data.uuid);
    } else assert.equal(poliza, null);
    // Version is a database-wide identity. Its exact value must match the sender
    // in this run, not the identity in another company's independent history.
    result[source] = [kind, status, poliza?.slice(company.length) || null];
    totals[status] = (totals[status] || 0) + 1;
  }
  const repeats = sql(
    "lp",
    readFileSync(new URL("./year-masked-repeat.sql", import.meta.url), "utf8").replaceAll("LOCAL_COMPANY", company),
  );
  assert.deepEqual(ledger(company), before);
  assert.deepEqual(outcome(pair), receipts);
  console.log(JSON.stringify({ mode, totals, stable: JSON.parse(repeats) }));
  return { result, businessHash: before.businessHash };
}
const cases = await Promise.all([replay(true), replay(false)]);
assert.deepEqual(cases[0], cases[1], "Different decisions or ledger in the annual and monthly runs");
console.log(JSON.stringify({ identical: true, events: events.length, periods: 12 }));
