import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { account, doc, journal, money, uid, A } from "./fixtures.mjs";
import { bank, bankCatalog, statementSql, source, groupMatch } from "./banks.mjs";
import { cutBooks, monthly, invoice, fiscalDocs, exchange, event, paidTwice, foreign } from "./evidence.mjs";

const labels = JSON.parse(readFileSync(new URL("controls.json", import.meta.url), "utf8"));
assert.equal(labels.filter((x) => x.alert).length, 10);
assert.equal(labels.filter((x) => !x.alert).length, 10);
const serial = (x) => 10000 + x.serial * 10;
const day = "2026-11-16";
const key = (x) => "qa-" + x.serial;
const expected = {
  H01: (x) => ["journalId", key(x) + "-2", money(x.amount), "high"],
  H02: (x) => ["journalId", key(x), money(x.amount), "medium"],
  H03: (x) => ["uuid", uid(serial(x)), money(x.amount), "high"],
  H04: (x) => ["uuid", uid(serial(x)), money(x.amount), "high"],
  H05: (x) => ["bankId", bank(x.serial), null, "medium"],
  H06: (x) => ["sourceId", source(1, 11, x.serial - 1), money(x.variance), "critical"],
  H07: (x) => ["eventId", uid(serial(x) + 1), money(x.usd * 5), "high"],
  H08: (x) => ["accountId", key(x), money(x.amount), "medium"],
  H09: (x) => ["eventId", uid(serial(x) + 1), null, "high"],
  H10: (x) => ["category", "revenue", money(x.variance), "high"],
  H11: (x) => ["uuid", uid(serial(x)), money(x.variance), "high"],
  H12: (x) => ["evidenceId", uid(serial(x)), null, "high"],
};
function purchases(x, duplicate) {
  const n = serial(x),
    id = key(x);
  const lines = [
    ["cost", x.amount],
    ["cash", -x.amount],
  ];
  if (!duplicate)
    return (
      journal(id, n, day, "Compra por justificar", lines, { type: "EGRESO" }) +
      (x.alert ? "" : foreign(n, id, day, Math.round(x.amount / 17.5)))
    );
  const reference = "servicio-" + n;
  return (
    journal(id, n, day, "Operación A", lines, { ref: reference, type: "EGRESO", uuid: uid(n) }) +
    doc(n, id, "PA" + n, day, x.amount) +
    journal(id + "-2", n + 1, day, "Operación B", lines, {
      ref: x.alert ? reference : reference + "B",
      type: "EGRESO",
      uuid: x.alert ? null : uid(n + 1),
    }) +
    (x.alert ? "" : doc(n + 1, id + "-2", "PB" + n, day, x.amount))
  );
}
function variants(rule, rows) {
  const each = (fn) => rows.map((x) => fn(x, serial(x), key(x))).join("");
  const primary = bankCatalog([[1, "cash"]]);
  const [x] = rows;
  switch (rule) {
    case "H01":
      return (
        each((y) => purchases(y, true)) +
        primary +
        statementSql(
          1,
          11,
          rows.flatMap((y) => [
            [16, -y.amount / 100, "servicio-" + serial(y), key(y) + "-1"],
            ...(y.alert ? [] : [[16, -y.amount / 100, "servicio-" + serial(y) + "B", key(y) + "-2-1"]]),
          ]),
          "MXN",
          80000,
        )
      );
    case "H02":
      return each((y) => purchases(y, false));
    case "H03":
      return each(
        (y, n, id) =>
          journal(
            id,
            n,
            day,
            "Compra acreditada",
            [
              ["cost", y.amount],
              ["cash", -y.amount],
            ],
            { uuid: uid(n) },
          ) +
          doc(n, id, "CF" + n, day, y.amount, { status: y.alert ? "CANCELADO" : "VIGENTE" }) +
          `UPDATE cfdi_documents SET last_sat_check_at='2026-11-23T12:00:00Z' WHERE id='d-${n}';`,
      );
    case "H04":
      return each((y, n) => paidTwice(y.alert, n, y.amount));
    case "H05":
      return (
        each((y, n, id) => account(id, "102." + n, "Cuenta " + n, "ACTIVO")) +
        bankCatalog(rows.map((y) => [y.serial, key(y)])) +
        each((y) => (y.alert ? "" : statementSql(y.serial, 11)))
      );
    case "H06":
      return (
        primary +
        statementSql(
          1,
          11,
          rows.map((y) => [16, y.amount / 100, "Cobro " + y.serial]),
        ) +
        each((y, n, id) => {
          const applied = y.amount + (y.alert ? y.variance : 0);
          return (
            journal(id, n, day, "Aplicación", [
              ["cash", applied],
              ["customers", -applied],
            ]) + groupMatch(source(1, 11, y.serial - 1), id + "-0", id, money(applied))
          );
        })
      );
    case "H07":
      return each((y, n) => exchange(n, y.usd * 100, y.alert ? 17.3 : 17.25));
    case "H08":
      return (
        account(key(x), "107." + serial(x), "Temporal " + x.serial, "ACTIVO") +
        `INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${A}','role:unapplied_receipt','${key(x)}');` +
        journal("itm", 50, day, "Pago no identificado", [
          [key(x), x.amount],
          ["cash", -x.amount],
        ]) +
        (x.alert
          ? ""
          : journal("dst", 52, "2026-11-17", "Partida aclarada", [
              [key(x), -x.amount],
              ["customers", x.amount],
            ]))
      );
    case "H09":
      return each(
        (y, n, id) =>
          event(n, id, 1, "rejected", { uuid: uid(n + 2) }) +
          event(
            n + 1,
            id,
            2,
            y.alert ? "rejected" : "approved",
            { uuid: uid(n + 2) },
            "sale",
            y.alert ? null : "V1",
          ),
      );
    case "H10":
      return monthly(x.amount, x.amount + (x.alert ? x.variance : 0));
    case "H11":
      return each((y, n) => invoice(y.amount, 17521, 3440, y.alert ? y.variance : 0, n));
    case "H12":
      return fiscalDocs(x.amount, x.amount, x.amount - (x.alert ? x.variance : 0), true, A, serial(x));
    default:
      throw Error("Regla sin etiquetas");
  }
}

export async function validateLabels(t, rule) {
  const single = ["H08", "H10", "H12"].includes(rule);
  const batches = single ? labels.map((x) => [x]) : [labels];
  const result = {
    rule,
    labels: labels.length,
    correct: 0,
    controls: 0,
    spurious: 0,
    missed: 0,
    abstain: 0,
    critical: 0,
    items: [],
  };
  t.report.validation = result;
  for (const rows of batches) {
    t.seed(
      cutBooks(rule === "H10" ? rows[0].amount : 1000000) + variants(rule, rows),
      null,
      "Validación independiente en centavos " + rule + " · " + rows.map((x) => x.serial).join(","),
    );
    const { coverage, cases } = await t.review([rule]);
    const r = coverage.rules[rule];
    result.abstain += r.notEvaluated;
    assert.ok(r.evaluated >= rows.length, JSON.stringify(r));
    const remaining = new Set(cases);
    for (const row of rows) {
      const [field, identity, amount, priority] = expected[rule](row);
      const match = cases.filter(
        (c) => c.rules.includes(rule) && c.evidence.some((e) => e[field] === identity),
      );
      const isCorrect = match.length === 1 && match[0].amount === amount && match[0].priority === priority;
      result.items.push({
        serial: row.serial,
        identity,
        expected: row.alert,
        actual: match.map((c) => c.caseId),
        amount: row.alert ? amount : null,
      });
      if (row.alert) {
        if (!isCorrect) {
          result.missed++;
          continue;
        }
        if (rule === "H12")
          assert.deepEqual(match[0].reasons[0].detail.stages, [
            { stage: "returnToPayments", difference: money(row.variance) },
          ]);
        if (priority === "critical") result.critical++;
        result.correct++;
        remaining.delete(match[0]);
      } else if (!match.length) result.controls++;
    }
    result.spurious += remaining.size;
  }
  result.precision = result.correct / (result.correct + result.spurious);
  result.recall = result.correct / (result.correct + result.missed);
  assert.equal(result.abstain, 0);
  assert.equal(result.controls, 10);
  assert.ok(result.precision >= 0.95 && result.recall >= 0.95, JSON.stringify(result.items));
  if (rule === "H06") assert.equal(result.critical, 10);
}
