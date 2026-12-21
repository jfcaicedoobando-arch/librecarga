/** Run with node scripts/puente/year-control.mjs after bootstrapping the isolated bridge.
 * JSON amounts are signed cents. Synthetic operating data and approved journal fixtures
 * exercise the actual reconciliation functions, independently of HTTP delivery tests.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { assertLocalDocker, containerName, docker, net, sql } from "./local-docker.mjs";
import { reference, expectedFault } from "./year-control-oracle.mjs";

assertLocalDocker();
assert.equal(docker(["network", "inspect", "--format", "{{.Internal}}", net]).stdout.trim(), "true");
const org = randomUUID();
function isolated(key) {
  const inspect = docker(["inspect", "--format", "{{json .NetworkSettings.Networks}}", containerName(key, "db")]);
  assert.deepEqual(Object.keys(JSON.parse(inspect.stdout)), [net]);
  assert.equal(
    sql(
      key,
      "SELECT to_regclass('puente_test.migrations') IS NOT NULL " +
        "AND current_setting('cron.launch_active_jobs')='off' AND current_setting('server_version_num')::int/10000=17",
    ),
    "t",
  );
  const empty =
    key === "lc"
      ? [
          "organizations",
          "facturas",
          "proveedor_facturas",
          "cuentas_bancarias",
          "bbva_movimientos",
          "pagos_factura",
          "pagos_proveedor",
        ].map(
          (t) =>
            "NOT EXISTS(SELECT FROM " +
            t +
            " WHERE " +
            (t === "organizations" ? "id" : "organization_id") +
            "='" +
            org +
            "')",
        )
      : ["companies", "polizas", "accounts", "lc_proposals"].map(
          (t) =>
            "NOT EXISTS(SELECT FROM " +
            t +
            " WHERE " +
            (t === "companies" ? "id" : "company_id") +
            "='ctrl_" +
            org +
            "')",
        );
  const check = "SELECT " + empty.join(" AND ");
  assert.equal(sql(key, check), "t");
  const input = ["data", key]
    .map((name) => readFileSync(new URL("./year-control-" + name + ".sql", import.meta.url), "utf8"))
    .join("\n");
  assert.doesNotMatch(input, /\bCOMMIT\b/i);
  const batch =
    "BEGIN; SET LOCAL ROLE postgres; SET LOCAL timezone='America/Mexico_City'; " +
    "SET LOCAL statement_timeout='90s'; SET LOCAL lock_timeout='5s';\n" +
    input.replaceAll("TEST_ORG", org) +
    "\nROLLBACK;";
  try {
    return sql(key, batch)
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
  } finally {
    assert.equal(sql(key, check), "t", "La empresa de prueba no volvió al estado inicial en " + key);
  }
}

function cents(amount) {
  assert.equal(typeof amount, "number", "Un dato faltante no equivale a cero");
  const value = Math.round(amount * 100);
  assert.ok(Number.isSafeInteger(value) && value / 100 === amount);
  return value;
}
const [lc] = isolated("lc");
const [lp, damaged, restored] = isolated("lp");
assert.deepEqual(restored, lp, "La restauración modificó los saldos o los auxiliares");
const months = Array.from({ length: 12 }, (_, i) =>
  i === 11 ? "2026-12-11" : new Date(Date.UTC(2026, i + 1, 0)).toISOString().slice(0, 10),
);
const extras = ["2026-01-01", "2026-08-09", "2026-08-10", "2026-12-31"];
const dates = [...months, ...extras].sort();
for (const rows of [lc, lp, damaged])
  assert.deepEqual(
    rows.map((r) => r.date),
    dates,
  );

const matrix = [],
  checks = [],
  probes = [],
  faults = [];
for (const [i, date] of dates.entries()) {
  const oracle = reference(date),
    sender = lc[i],
    receiver = lp[i];
  const sample = { date, ...oracle };
  for (const result of [sender, receiver]) {
    for (const k of ["usd", "eur", "taxSales", "taxPurchases"]) {
      assert.equal(cents(result[k]), oracle[k], date + " " + k);
    }
    const banks = Object.fromEntries(Object.entries(result.aux).map(([k, v]) => [k, cents(v)]));
    assert.deepEqual(banks, oracle.bank, date + " auxiliares de bancos");
  }
  assert.equal(receiver.journals, oracle.journals, date + " pólizas");
  assert.equal(cents(receiver.trialDebit), oracle.debit, date + " cargos");
  assert.equal(cents(receiver.trialCredit), oracle.debit, date + " abonos");
  assert.equal(cents(receiver.exclusive), oracle.exclusive, date + " exclusivo de LibrePaq");
  if (extras.includes(date)) probes.push(sample);
  else checks.push(sample);
  for (const [metric, control] of Object.entries(oracle.metrics)) {
    const origin = cents(sender.metrics[metric]),
      target = cents(receiver.metrics[metric]);
    const justified = metric === "costs" ? cents(receiver.exclusive) : 0;
    const gross = target - origin,
      pending = gross - justified;
    const testGross = cents(damaged[i].metrics[metric]) - origin;
    const testPending = testGross - justified;
    assert.equal(origin, control, date + " LibreCarga " + metric);
    assert.equal(target, control + justified, date + " LibrePaq " + metric);
    assert.equal(pending, 0);
    assert.equal(testPending, expectedFault(date, metric), date + " error inducido " + metric);
    if (extras.includes(date)) continue;
    const basis = ["costs", "revenue"].includes(metric) ? "flow" : "balance";
    const complete = date !== "2026-12-11";
    matrix.push({ date, metric, basis, control, origin, target, gross, justified, pending, complete });
    if (testPending) faults.push({ date, metric, gross: testGross, justified, pending: testPending });
  }
}
assert.equal(matrix.length, 60);
assert.equal(new Set(faults.map((f) => f.metric)).size, 5);
assert.ok(faults.some((f) => f.metric === "costs" && !f.gross && f.pending === -7125));
assert.equal(matrix.filter((r) => !r.complete).length, 5);
assert.notEqual(reference("2026-12-11").metrics.banks, reference("2026-12-31").metrics.banks);
console.log(
  JSON.stringify({
    synthetic: true,
    units: "cents",
    currency: "MXN except nominal usd/eur",
    gross: "LibrePaq minus LibreCarga",
    partialFrom: "2026-12-12",
    date31: "December 31 is a synthetic counterfactual only",
    reverted: true,
    matrix,
    checks,
    probes,
    faults,
  }),
);
