import assert from "node:assert/strict";
import { test, M0, M1, T, L, F, P, D, FILE, allPages } from "./scenario.mjs";
import { A, reference, account, journal, uid, repXml, doc } from "./fixtures.mjs";
import { draft, rebuilt, capture, bankId } from "./rebuild.mjs";
import { period } from "./client.mjs";
import { cents } from "./control.mjs";

function trial(r, key) {
  const expected = reference(key);
  for (const field of ["debit", "credit"]) assert.equal(cents(r.totals[field]), expected.side, field);
  for (const field of ["finalDebit", "finalCredit"])
    assert.equal(cents(r.totals[field]), expected.balance, field);
  for (const field of ["difference", "finalDifference"]) assert.equal(r.totals[field], "0.00", field);
  for (const id of ["cash", "customers", "vat", "suspense"])
    assert.equal(cents(r.rows.find((a) => a.accountId === id).closing), expected[id], id);
}
function validate(r, key) {
  const expected = reference(key);
  assert.equal(r.totals.balance.difference, "0.00");
  for (const k of ["assets", "liabilities", "equity"]) assert.equal(cents(r.totals.balance[k]), expected[k], k);
  for (const k of ["period", "monthly", "yearToDate"])
    assert.equal(cents(r.totals[k].profit), expected.profit, k);
  assert.equal(r.totals.unexplained, "0.00");
}
async function figure(page, pattern) {
  await page.getByText(pattern).first().waitFor({ timeout: 8000 });
}
async function tab(page, name) {
  await page.getByText(name, { exact: true }).first().click({ timeout: 6000 });
}
test("F01", async (t) => {
  t.seed();
  const r = await t.read(T);
  trial(r, "M0");
  assert.equal(r.matchedCount, 10);
  await t.view("/reportes", "balanza", async (p) => {
    await tab(p, "Balanza de Comprobación");
    await figure(p, /20,726\.00/);
    await figure(p, /31,600\.00/);
  });
});
test("F02", async (t) => {
  t.seed();
  const bank = await t.read(T, { code: "102" });
  const aux = await allPages(
    t.client,
    L,
    { ...period, accountId: bank.rows[0].accountId, limit: 2, dataVersion: bank.dataVersion },
    "movementId",
    2,
  );
  assert.deepEqual(
    aux.rows.map((m) => m.balance),
    ["24640.00", "21160.00", "21044.00", "20794.00"],
  );
  assert.equal(aux.pages[0].totals.opening, "20000.00");
  assert.equal(aux.pages[1].totals.pageOpening, "21160.00");
  assert.equal(aux.pages[1].totals.closing, "20794.00");
});
test("F03", async (t) => {
  t.seed();
  for (const [accountId, nature, debit, credit, closing] of [
    ["pending", "ACREEDORA", "640.00", "1600.00", "960.00"],
    ["customers", "DEUDORA", "11600.00", "4640.00", "6960.00"],
  ]) {
    const { totals, rows } = await t.read(L, { accountId });
    assert.deepEqual(
      [totals.nature, totals.debit, totals.credit, totals.closing],
      [nature, debit, credit, closing],
    );
    assert.equal(rows.at(-1).balance, closing);
    assert.equal(rows.find((m) => m.debit !== "0.00").debit, debit);
    assert.equal(rows.find((m) => m.credit !== "0.00").credit, credit);
  }
});
test("F04", async (t) => {
  t.seed(
    M0() +
      account("group", "119", "Grupo neto", "ACTIVO", { group: true }) +
      account("regular", "119.01", "Principal", "ACTIVO", { parent: "119" }) +
      account("contra", "119.02", "Complementaria", "ACTIVO", { parent: "119", nature: "ACREEDORA" }) +
      journal("RA", 3, "2026-11-20", "Contracuenta", [
        ["regular", 20000],
        ["contra", -5500],
        ["capital", -14500],
      ]),
  );
  const q = { accountId: "group", includeDescendants: true };
  const { totals, rows } = await t.read(T, q);
  assert.equal(rows.length, 3);
  assert.equal(rows[0].closing, "145.00");
  assert.deepEqual(
    [totals.filtered.debit, totals.filtered.credit, totals.filtered.finalDebit],
    ["200.00", "55.00", "145.00"],
  );
  assert.equal(totals.debit, "20926.00");
  assert.equal(totals.finalDifference, "0.00");
  assert.equal((await t.read(L, q)).totals.closing, "145.00");
  await t.fail(L, { accountId: "group" }, "MCP_ACCOUNT");
});
test("F05", async (t) => {
  t.seed(
    M0() +
      journal(
        "OLD",
        3,
        "2026-11-23",
        "Registro histórico",
        [
          ["fees", 2000],
          ["cash", -2000],
        ],
        { status: "BORRADOR" },
      ) +
      journal(
        "WAIT",
        4,
        "2026-11-23",
        "Revisada sin aprobar",
        [
          ["fees", 3000],
          ["cash", -3000],
        ],
        { status: "REVISADA" },
      ) +
      journal("REV", 5, "2026-11-24", "Reversa comisión", [
        ["cash", 11600],
        ["fees", -10000],
        ["vat", -1600],
      ]) +
      "UPDATE polizas SET reversed_poliza_id='G2' WHERE id='REV';",
  );
  const legacy = await t.read(P);
  assert.equal(legacy.rows.find((j) => j.journalId === "OLD").affectsBalance, true);
  assert.equal((await t.read(L, { accountId: "fees" })).totals.closing, "50.00");
  t.modify(
    `INSERT INTO bank_registry_settings(company_id,active) VALUES('${A}',true)
    ON CONFLICT(company_id) DO UPDATE SET active=true`,
    "Flujo de aprobación activo",
  );
  const items = (await t.read(P)).rows;
  assert.equal(items.find((j) => j.journalId === "G2").reversed, true);
  assert.equal(items.find((j) => j.journalId === "REV").reverses, "G2");
  assert.deepEqual(
    items
      .filter((j) => !j.affectsBalance)
      .map((j) => j.status)
      .sort(),
    ["BORRADOR", "REVISADA"],
  );
  const { rows, totals } = await t.read(L, { accountId: "fees" });
  assert.deepEqual(
    rows.map((x) => x.journalId),
    ["G2", "REV"],
  );
  assert.equal(totals.closing, "0.00");
});
test("F06", async (t) => {
  t.seed();
  const r = await t.read(F);
  validate(r, "M0");
  const f = r.rows.find((x) => x.profitContribution === "-3000.00");
  const l = await t.read(L, { accountId: f.accountId, dataVersion: r.dataVersion });
  assert.equal(l.rows[0].journalId, "G1");
  assert.equal((await t.client.read(FILE, { journalId: l.rows[0].journalId })).documents[0].uuid, uid(3));
  await t.view("/reportes", "balance", async (p) => {
    await tab(p, "Estado de Resultados (%)");
    await figure(p, /6,900\.00/);
    await tab(p, "Balance General (%)");
    await figure(p, /28,500\.00/);
    await figure(p, /1,600\.00/);
  });
});
test("F07", async (t) => {
  t.seed();
  const { totals } = await t.read(F, { comparePeriod: 10 });
  assert.equal(totals.comparison.previous.revenue, "0.00");
  assert.deepEqual(totals.comparison.change.revenue, { amount: "10000.00", percent: null });
  assert.equal(totals.explained, "6900.00");
  assert.equal(totals.unexplained, "0.00");
  const both = await t.read(F, { fromPeriod: 10 });
  assert.equal(both.totals.period.profit, "6900.00");
  assert.equal(both.totals.yearToDate.revenue, "10000.00");
});
test("F08", async (t) => {
  t.seed(
    M0() +
      account("result", "302.01", "Resultado del ejercicio", "CAPITAL") +
      journal(
        "ADJ",
        1,
        "2026-12-31",
        "Ajuste de cierre",
        [
          ["fees", 10000],
          ["cash", -10000],
        ],
        { period: 13 },
      ) +
      journal(
        "CLOSE",
        2,
        "2026-12-31",
        "Cierre anual",
        [
          ["sales", 1000000],
          ["fees", -20000],
          ["freight", -300000],
          ["result", -680000],
        ],
        { period: 13, origin: "CIERRE_ANUAL" },
      ),
  );
  const dec = await t.read(F, { fromPeriod: 12, toPeriod: 12 });
  const p13 = { fromPeriod: 13, toPeriod: 13 };
  const closed = await t.read(F, p13);
  const jan = await t.read(F, { year: 2027, fromPeriod: 1, toPeriod: 1 });
  assert.equal(dec.totals.yearToDate.profit, "6900.00");
  assert.deepEqual(
    (await t.read(P, p13)).rows.map((j) => j.origin),
    ["MANUAL", "CIERRE_ANUAL"],
  );
  assert.equal(closed.totals.beforeClose, true);
  assert.equal(closed.totals.yearToDate.profit, "6800.00");
  assert.equal(closed.totals.period.profit, "-100.00");
  assert.equal(closed.totals.unexplained, "0.00");
  assert.equal(closed.totals.balance.equity, "26800.00");
  assert.equal(jan.totals.yearToDate.profit, "0.00");
  assert.equal(jan.totals.balance.equity, "26800.00");
  assert.equal(jan.rows.find((x) => x.accountId === "result").opening, "6800.00");
  assert.equal(jan.rows.find((x) => x.accountId === "cash").opening, "20694.00");
});
test("F09", async (t) => {
  t.seed(
    M0() +
      account("fx", "102.18", "Banco USD", "ACTIVO", { currency: "USD" }) +
      journal("USD", 3, "2026-11-22", "Cobro en dólares", [
        ["fx", 172517],
        ["customers", -172517],
      ]) +
      "UPDATE poliza_movements SET cargo_me=100.01,tipo_cambio=17.25000000 WHERE id='USD-0';" +
      doc(210, "USD", "P-USD", "2026-11-22", 0, {
        type: "P",
        paid: "2026-11-22",
        xml: repXml(uid(1), 10001, { currency: "USD", rate: "17.25000000" }),
      }),
  );
  const [first] = (await t.read(L, { accountId: "fx" })).rows;
  assert.deepEqual(
    [first.nominal, first.convertedMxn, first.valuationDifference],
    ["100.01", "1725.17", "0.00"],
  );
  assert.equal((await t.read(D, { uuid: uid(210) })).rows[0].payments[0].payment_rate, "17.25000000");
  t.modify(
    "UPDATE poliza_movements SET tipo_cambio=NULL WHERE id='USD-0';DELETE FROM cfdi_documents WHERE id='d-210'",
    "Sin paridad",
  );
  const { rows, coverage } = await t.read(L, { accountId: "fx" });
  assert.equal(rows[0].nominal, "100.01");
  assert.equal(rows[0].convertedMxn, null);
  assert.equal(rows[0].observedRate, null);
  assert.equal(coverage.status, "partial");
  assert.deepEqual(coverage.missing, ["exchangeRate"]);
});
test("F10", async (t) => {
  t.seed(M0() + rebuilt(t.g.owner));
  const a = await t.read(T, { code: "001" });
  const b = await t.read(T, { ...draft, code: "001" });
  assert.notEqual(a.dataVersion, b.dataVersion);
  assert.deepEqual([a.rows[0].closing, b.rows[0].closing, b.rows[0].accountId], ["320.00", "555.00", bankId]);
  assert.equal((await t.read(L, { ...draft, accountId: bankId })).totals.closing, "555.00");
  await t.fail(L, { ...draft, accountId: "historical" }, "MCP_ACCOUNT");
  t.modify(`UPDATE rebuild_years SET generation=generation+1 WHERE run_id='${capture}'`, "Generación 2");
  await t.fail(L, { ...draft, accountId: bankId }, "MCP_CUT");
  assert.equal((await t.read(L, { ...draft, generation: 2, accountId: bankId })).scope.generation, 2);
});
test("F11", async (t) => {
  for (const opening of ["NULL", "0"]) {
    t.seed(M0() + rebuilt(t.g.owner, opening), null, opening);
    const r = await t.read(L, { ...draft, accountId: bankId });
    const er = await t.read(F, draft);
    assert.equal(r.coverage.status, opening === "0" ? "complete" : "partial");
    assert.equal(r.totals.opening, opening === "0" ? "0.00" : null);
    assert.equal(r.rows[0].balance, opening === "0" ? "555.00" : null);
    assert.equal(er.totals.balance === null, opening !== "0");
  }
});
test("F12", async (t) => {
  t.seed();
  const a = await t.read(F);
  t.seed(M1(), null, "M1");
  const b = await t.read(F);
  validate(a, "M0");
  validate(b, "M1");
  trial(await t.read(T), "M1");
  assert.equal(cents(b.totals.period.profit) - cents(a.totals.period.profit), -300000);
  const delta = (id) =>
    cents(b.rows.find((v) => v.accountId === id).closing) -
    cents(a.rows.find((v) => v.accountId === id).closing);
  assert.deepEqual([delta("cash"), delta("freight"), delta("vat")], [-348000, 300000, 48000]);
  const duplicate = await t.review(["H01", "H02"]);
  assert.ok(duplicate.cases.some((x) => x.rules.includes("H01")));
  await t.view("/reportes", "resultado", async (p) => {
    await tab(p, "Balanza de Comprobación");
    await figure(p, /17,314\.00/);
    await tab(p, "Estado de Resultados (%)");
    await figure(p, /3,900\.00/);
  });
});
