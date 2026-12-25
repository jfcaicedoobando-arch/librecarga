/** Read a masked, offline projection on stdin. Never open an ERP connection outside the isolated pair. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { assertLocalDocker, containerName, docker, net, sql } from "./local-docker.mjs";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const annual = process.argv.includes("--annual");
const exceptions = annual || process.argv.includes("--exceptions");
const closing = annual || process.argv.includes("--closing");
const targets = process.argv.slice(2).filter(arg => !["--exceptions", "--closing", "--annual"].includes(arg));
if (!targets.length) targets.push("lc", "lp");
const input = JSON.parse(readFileSync(0, "utf8"));
for (const group of ["items", "journals", "docs", "lines", "extra"])
  assert.ok(Array.isArray(input[group]), group);
const docByUuid = new Map(input.docs.map((doc) => [doc.u, doc]));
assert.equal(docByUuid.size, input.docs.length);
for (const doc of input.extra) {
  assert.ok(!docByUuid.has(doc.u) && !doc.p);
  docByUuid.set(doc.u, doc);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
for (const row of [...input.items, ...input.docs, ...input.extra, ...input.lines, ...input.journals]) {
  for (const key of ["u", "candidate", "id", "p"]) if (row[key]) assert.match(row[key], uuid);
  if (row.ref) assert.match(row.ref, /^[A-F0-9]{18}$/);
  if (row.d) assert.match(row.d, /^2026-\d{2}-\d{2}$/);
  assert.ok(
    Object.values(row).every(
      (v) =>
        v == null ||
        typeof v === "number" ||
        typeof v === "boolean" ||
        (typeof v === "string" && /^[a-zA-Z0-9_.-]{1,40}$/.test(v)),
    ),
    "Only masked scalar data is allowed",
  );
}
// No original XML, bank details, vendor names, production credentials or raw SQL.
const items = input.items.map((row) => {
  const doc = docByUuid.get(row.u);
  // A REP denominated in MXN cannot supply the FX rate of a USD bank payment.
  const compatible = doc?.cur === row.cur && !row.blocked_tc;
  return { ...row, rate: compatible ? doc.rate : null };
});
const read = (name) => readFileSync(new URL(name, import.meta.url), "utf8");
// Count the original input independently of the staging views and their filters.
// Missing sources cannot be made to disappear by excluding them on both sides.
function verifyAnnual(key, report) {
  assert.equal(report.annualMonths.length, 12);
  for (const [i, row] of report.annualMonths.entries()) {
    const prefix = "2026-" + String(i + 1).padStart(2, "0") + "-";
    const inMonth = (x) => x.d.startsWith(prefix);
    const month = items.filter(inMonth);
    assert.equal(row.month, i + 1);
    assert.ok(month.length > 0, "Missing sources in " + prefix);
    if (key === "lc") {
      assert.equal(row.sources, month.length);
      assert.equal(row.stable, month.length);
      assert.equal(row.unchanged + row.retry, month.length);
      assert.equal(row.ready + row.review + row.cancelled, month.length);
      assert.equal(row.newEvents, 0);
    } else {
      assert.ok(row.asOf.startsWith(prefix));
      assert.equal(row.journals, input.journals.filter(inMonth).length);
      assert.equal(row.accrualsSeparate, month.filter(x => ["accrual_income", "accrual_cost"].includes(x.kind)).length);
      assert.equal(row.statementsSeparate, month.filter(x => x.kind === "statement").length);
      assert.equal(row.events + row.accrualsSeparate + row.statementsSeparate, month.length);
      assert.equal(row.events, row.proposals);
      assert.equal(row.events, row.acknowledgments);
      assert.equal(row.replays, row.events * report.replays);
      assert.equal(row.unchanged, true);
    }
  }
  if (key === "lp") {
    assert.equal(report.annualMonths.reduce((sum, m) => sum + m.movements, 0), input.lines.length);
  }
}
for (const key of targets) {
  assert.ok(key === "lc" || key === "lp");
  const network = JSON.parse(
    docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", containerName(key, "db")]).stdout,
  );
  assert.deepEqual(Object.keys(network), [net]);
  assert.equal(
    sql(
      key,
      "SELECT to_regclass('puente_test.migrations') IS NOT NULL AND current_setting('cron.launch_active_jobs')='off'",
    ),
    "t",
  );
  const payload =
    key === "lc"
      ? { items }
      : { items, docs: [...docByUuid.values()], lines: input.lines, journals: input.journals };
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64");
  const statement = read(key === "lc" ? "history-months.sql" : "history-vault.sql").replace(
    "MASKED_INPUT",
    "convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb",
  );
  assert.match(statement, /ROLLBACK;\s*$/);
  const check =
    key === "lc"
      ? "select md5(pg_get_viewdef('public.lp_financial_sources'::regclass)),count(*) from lp_outbox"
      : "select (select count(*) from polizas),(select count(*) from poliza_movements),count(*) from lc_proposals";
  const before = sql(key, check);
  const test = statement.replace("BEGIN;", "BEGIN;" +
    (annual ? " SET LOCAL puente_test.annual='on';" : "") +
    (exceptions ? " SET LOCAL puente_test.exceptions='on';" : "") +
    (closing ? " SET LOCAL puente_test.closing='on';" : ""));
  const report = JSON.parse(sql(key, test));
  if (exceptions) assert.ok(report.testedCases > 0, "Missing exception controls");
  if (closing) assert.equal(report.testedCutoffs, 12, "Missing accounting cutoffs");
  if (annual) verifyAnnual(key, report);
  assert.equal(sql(key, check), before, "The test must restore the initial state");
  console.log(JSON.stringify({ key, ...report, rollback: true }));
}
