import assert from "node:assert/strict";
import { test, M0, M1, H, Q, D, P } from "./scenario.mjs";
import { A, uid, account, base, journal, repeatFreight } from "./fixtures.mjs";
import { bank, normalBank, bankCatalog, source, statementSql } from "./banks.mjs";
import {
  event,
  foreign,
  paidTwice,
  deposit,
  exchange,
  received,
  cutBooks,
  monthly,
  invoice,
  fiscalDocs,
} from "./evidence.mjs";
import { limitedCompany, limitedKey } from "./restricted.mjs";
import { period } from "./client.mjs";

function one(report, rule) {
  assert.equal(report.cases.length, 1, JSON.stringify(report.coverage.rules));
  const c = report.cases[0];
  assert.ok(c.rules.includes(rule));
  return c;
}
function clear(report, rule) {
  assert.equal(report.cases.length, 0, JSON.stringify(report.cases.map((c) => c.rules)));
  assert.ok(report.coverage.rules[rule].evaluated > 0, rule);
}
test("H01", async (t) => {
  t.seed(M1(), null, "M1");
  const a = await t.review(["H01", "H02"]);
  const f = one(a, "H01");
  assert.deepEqual(f.rules, ["H01", "H02"]);
  assert.equal(f.amount, "3480.00");
  assert.equal(a.summary.totals.exposureByCurrency.MXN, "3480.00");
  const { expense, vat, bankEntries } = f.reasons[0].detail;
  assert.deepEqual([expense, vat, bankEntries], ["3000.00", "480.00", 1]);
  assert.deepEqual(
    f.evidence.flatMap((e) => (e.journalId ? [e.journalId] : [])),
    ["G1", "G3"],
  );
  assert.ok(f.evidence.some((e) => e.sourceId === source(1, 11, 1)));
  const row = await t.read(Q, {
    rules: ["H01", "H02"],
    dataVersion: a.summary.dataVersion,
    caseId: f.caseId,
    priority: "high",
    rule: "H02",
  });
  assert.equal(row.rows[0].revision, f.revision);
  t.seed(M0(false) + repeatFreight(true) + normalBank(true), null, "Dos servicios");
  clear(await t.review(["H01", "H02"]), "H01");
});
test("H02", async (t) => {
  const purchase = journal(
    "BUY",
    7,
    "2026-11-20",
    "Compra a tercero",
    [
      ["freight", 175000],
      ["cash", -175000],
    ],
    { type: "EGRESO" },
  );
  t.seed(M0() + purchase);
  const f = one(await t.review(["H02"]), "H02");
  assert.equal(f.evidence[0].journalId, "BUY");
  assert.ok(f.missing);
  assert.equal(f.area, "Compras");
  t.modify(foreign(571, "BUY", "2026-11-20", 10000), "Invoice alternativa");
  clear(await t.review(["H02"]), "H02");
  assert.equal((await t.read(D, { journalId: "BUY" })).rows[0].satStatus, "not_applicable");
});
test("H03", async (t) => {
  t.seed(
    M0() +
      `UPDATE cfdi_documents SET status_sat='CANCELADO' WHERE id='d-3';
    INSERT INTO sat_checks(company_id,doc,uuid,checked_at,status,source) VALUES('${A}','d-3','${uid(3)}','2026-11-17T19:00Z','CANCELADO','manual');`,
  );
  const f = one(await t.review(["H03"]), "H03");
  assert.equal(f.evidence[0].uuid, uid(3));
  assert.equal(f.amount, "3480.00");
  assert.equal(Date.parse(f.reasons[0].detail.checkedAt), Date.parse("2026-11-17T19:00Z"));
  t.modify(
    journal("REVERSE", 4, "2026-11-19", "Reversa íntegra", [
      ["cash", 348000],
      ["freight", -300000],
      ["vat", -48000],
    ]) + "UPDATE polizas SET reversed_poliza_id='G1' WHERE id='REVERSE'",
    "Asiento inverso",
  );
  clear(await t.review(["H03"]), "H03");
  assert.equal((await t.read(P, { uuid: uid(3) })).rows[0].reversed, true);
});
test("H04", async (t) => {
  t.seed(M0() + paidTwice(true));
  const f = one(await t.review(["H04"]), "H04");
  assert.equal(f.amount, "4640.00");
  assert.deepEqual(
    f.evidence.slice(0, 2).map((e) => e.uuid),
    [uid(530), uid(531)],
  );
  t.seed(M0() + paidTwice(false), null, "Sólo el sustituto conserva póliza");
  const b = await t.review(["H04"]);
  clear(b, "H04");
  assert.deepEqual(b.coverage.months[0].notices, [
    { rule: "H04", original: uid(530), replacement: uid(531), postings: 1 },
  ]);
});
test("H05", async (t) => {
  t.seed(
    M0(false) +
      account("cash2", "102.02", "Segundo banco", "ACTIVO") +
      bankCatalog([
        [1, "cash"],
        [2, "cash2"],
      ]) +
      statementSql(2, 11),
  );
  const r = await t.review(["H05"]);
  const f = one(r, "H05");
  assert.equal(f.evidence[0].bankId, bank(1));
  assert.equal(f.reasons[0].detail.days, 30);
  assert.equal(r.coverage.rules.H05.evaluated, 2);
  clear(await t.review(["H05"], { accountId: "cash2" }), "H05");
});
test("H06", async (t) => {
  for (const [parts, pending] of [
    [[99999], "0.01"],
    [[60000, 40000], null],
    [[60000, 40001], "-0.01"],
  ]) {
    t.seed(deposit(100000, parts), null, "Aplicaciones " + parts.join("+"));
    const r = await t.review(["H06"]);
    if (!pending) {
      clear(r, "H06");
      continue;
    }
    const f = one(r, "H06");
    assert.equal(f.evidence[0].sourceId, source(1, 11, 0));
    assert.equal(f.amount, "0.01");
    assert.equal(f.reasons[0].detail.remaining, pending);
    assert.equal(f.priority, pending === "0.01" ? "medium" : "critical");
  }
});
test("H07", async (t) => {
  t.seed(
    M0() +
      exchange(610) +
      exchange(620, 10000, 17.3, "EUR") +
      exchange(630, 10000, 17.3, "USD", 2) +
      exchange(640, 10000, 17.25),
  );
  const r = await t.review(["H07"]);
  const f = one(r, "H07");
  assert.equal(f.amount, "5.00");
  assert.equal(f.currency, "MXN");
  assert.equal(f.evidence[0].eventId, uid(611));
  assert.equal(f.reasons[0].detail.xmlRate, "17.25000000");
  assert.equal(r.coverage.rules.H07.notEvaluated, 2);
  assert.equal(r.coverage.rules.H07.evaluated, 2);
  assert.equal(r.coverage.status, "partial");
});
test("H08", async (t) => {
  t.seed();
  const f = one(await t.review(["H08"]), "H08");
  assert.equal(f.amount, "250.00");
  assert.equal(f.reasons[0].detail.daysSinceFirstMovement, 5);
  assert.equal(f.evidence[1].journalId, "T1");
  t.modify(
    journal("PAST", 80, "2026-10-01", "Partida anterior", [
      ["suspense", 70000],
      ["cash", -70000],
    ]) +
      journal("DONE", 81, "2026-10-27", "Aplicación completa", [
        ["cash", 70000],
        ["suspense", -70000],
      ]),
    "Saldo anterior liquidado",
  );
  const reopened = one(await t.review(["H08"]), "H08");
  assert.equal(reopened.reasons[0].detail.daysSinceFirstMovement, 5);
  assert.deepEqual(reopened.evidence.map((e) => e.journalId).filter(Boolean), ["T1"]);
  t.seed(
    base() +
      account("cleared", "107.02", "Destino temporal", "ACTIVO") +
      `INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${A}','role:unapplied_payment','cleared');` +
      "UPDATE accounts SET name='Anticipo temporal documentado' WHERE id='suspense';" +
      foreign(716, "T1", "2026-11-25", 1429),
    null,
    "Anticipo definitivo documentado",
  );
  clear(await t.review(["H08"]), "H08");
});
test("H09", async (t) => {
  t.seed(M0() + received());
  const r = await t.review(["H09"]);
  const f = one(r, "H09");
  assert.equal(f.evidence[0].eventId, uid(412));
  assert.equal(f.reasons[0].detail.status, "rejected");
  assert.equal(r.coverage.rules.H09.reasons.superseded, 1);
  assert.equal(r.summary.totals.sourcePaused, true);
  assert.equal(r.summary.totals.sourceInventoryConfirmed, false);
  assert.equal(t.db("select count(*) from lc_proposals where status='rejected'"), "2");
  t.modify(
    journal("DEC", 82, "2026-12-01", "Devengo posterior", [
      ["customers", 90000],
      ["sales", -90000],
    ]) + event(415, "entrada-diciembre", 1, "approved", { date: "2026-11-30", uuid: uid(415) }, "sale", "DEC"),
    "Registro en otro mes",
  );
  const later = await t.review(["H09"]);
  assert.equal(later.coverage.rules.H09.reasons.journalOutsidePeriod, 1);
  assert.equal(later.cases.length, 1);
});
test("H10", async (t) => {
  t.seed(cutBooks() + monthly(1000000, 1010000));
  const r = await t.review(["H10"]);
  const f = one(r, "H10");
  assert.equal(f.amount, "100.00");
  assert.equal(f.reasons[0].detail.category, "revenue");
  assert.equal(r.coverage.status, "complete");
  assert.equal(r.coverage.rules.H10.evaluated, 5);
  t.modify("UPDATE lc_monthly_snapshots SET generated_at=generated_at-interval '2 days'", "Corte vencido");
  for (const reason of ["staleCut", "missingCut"]) {
    if (reason === "missingCut") t.modify("DELETE FROM lc_monthly_snapshots", "Corte ausente");
    const q = await t.review(["H10"]);
    assert.equal(q.cases.length, 0);
    assert.equal(q.coverage.rules.H10.reasons[reason], 5);
    assert.equal(q.coverage.status, "partial");
  }
});
test("H11", async (t) => {
  t.seed(cutBooks() + invoice(116000, 46400, 11600, 100) + invoice(116000, 46400, 11600, 0, 520));
  const r = await t.review(["H11"]);
  const f = one(r, "H11");
  assert.equal(r.coverage.rules.H11.evaluated, 2);
  assert.equal(f.evidence[0].uuid, uid(510));
  const d = f.reasons[0].detail;
  assert.deepEqual([d.documentary, d.ledger, d.difference, f.amount], ["580.00", "581.00", "1.00", "1.00"]);
});
test("H12", async (t) => {
  t.seed(M0() + fiscalDocs());
  const f = one(await t.review(["H12"]), "H12");
  assert.equal(f.amount, null);
  assert.deepEqual(f.reasons[0].detail.stages, [
    { stage: "worksheetToReturn", difference: "50.00" },
    { stage: "returnToPayments", difference: "50.00" },
  ]);
  t.seed(M0() + fiscalDocs(100000, 95000, 90000, false), null, "Sin acuse");
  const m = await t.review(["H12"]);
  assert.equal(m.cases.length, 0);
  assert.equal(m.coverage.rules.H12.reasons.acknowledgement, 1);
  t.seed(fiscalDocs(100000, 95000, 90000, true, limitedCompany), null, "Sin permiso fiscal");
  t.verify();
  const credential = limitedKey(t.g.member);
  t.mark("Clave con acceso histórico");
  const client = await t.access("limited", credential);
  const q = await client.read(H, { ...period, rules: ["H12"] });
  assert.equal(q.scope.company, limitedCompany);
  assert.equal(q.matchedCount, 0);
  assert.equal(q.coverage.rules.H12.reasons.restricted, 1);
  assert.doesNotMatch(JSON.stringify(q), /OPERACION810|950\.00|900\.00|IVA-RET/);
});
