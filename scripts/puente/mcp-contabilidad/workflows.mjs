import assert from "node:assert/strict";
import { test, M0, M1, T, L, F, P, D, H, Q, FILE } from "./scenario.mjs";
import { uid, account, journal, doc, repeatFreight } from "./fixtures.mjs";
import { bankCatalog, statementSql, source, statement, groupMatch } from "./banks.mjs";
import { event, foreign, monthly, signed } from "./evidence.mjs";
import { queue, withOrigin } from "./paired.mjs";
import { cents } from "./control.mjs";

function ask(t, prompt) {
  // La IA se sustituye por una ruta reproducible. Las respuestas proceden de los MCP.
  t.report.prompt = prompt;
  return t.read;
}
async function visible(page, pattern) {
  await page.getByText(pattern).first().waitFor({ timeout: 9000 });
}
test("X01", async (t) => {
  t.seed();
  const read = ask(t, "¿Por qué hay saldo en la cuenta temporal de noviembre? Muéstrame qué falta revisar.");
  const list = await read(T, { text: "temporal" });
  assert.equal(list.matchedCount, 1);
  const { accountId, closing } = list.rows[0];
  const aux = await read(L, { accountId, dataVersion: list.dataVersion });
  assert.deepEqual([closing, aux.rows[0].balance], ["250.00", "250.00"]);
  const { journalId, url } = aux.rows[0];
  assert.equal(journalId, "T1");
  const file = await t.client.read(FILE, { journalId });
  assert.equal(file.journals[0].matches.length, 1);
  assert.equal(file.documents.length, 0);
  const r = await t.review(["H08"], { accountId });
  assert.equal(r.summary.ledgerVersion, list.dataVersion);
  assert.equal(r.cases[0].amount, closing);
  assert.match(r.cases[0].missing, /Destino/);
  await t.view(url, "temporal", async (page) => {
    await visible(page, /Pendiente de clasificación/);
    await visible(page, /250\.00/);
  });
});
test("X02", async (t) => {
  const ready = 920;
  t.seed(
    M0() +
      event(ready, uid(ready + 5000), 2, "approved", {}, "sale", "V1") +
      event(921, uid(5921), 1, "pending", { date: "2026-10-03", uuid: uid(91) }) +
      monthly(0, 0, { date: "2026-10-31" }) +
      monthly(1000000, 1000000),
    queue([
      [ready, "2026-11-03", 2, "sent"],
      [921, "2026-10-03", 1, "sent", 91],
      [922, "2026-11-05", 1, "queued", 92],
    ]),
    "Dos meses en pausa",
  );
  ask(t, "Compara los envíos de octubre y noviembre con lo recibido y contabilizado en LibrePaq.");
  const comparisons = [];
  await withOrigin(t, async (query) => {
    for (const m of [10, 11]) {
      const src = await query(m);
      const dst = await t.client.read("lp_estado_recepcion", { year: 2026, month: m });
      assert.equal(dst.sourcePaused, true);
      assert.equal(dst.nextOffset, null);
      assert.equal(src.siguienteOffset, null);
      assert.equal(src.revisados, m === 10 ? 1 : 2);
      assert.equal(dst.events.length, 1);
      for (const e of src.eventos) {
        const j = dst.events.find((p) => p.eventId === e.evento && p.version === e.version);
        if (j) assert.equal(j.effectiveDate, e.fechaPreparada);
        comparisons.push([m, e.evento, j?.status ?? "sin acuse", j?.journalId ?? null, e.cola]);
      }
    }
  });
  assert.deepEqual(comparisons, [
    [10, uid(921), "pending", null, "sent"],
    [11, uid(922), "sin acuse", null, "queued"],
    [11, uid(920), "approved", "V1", "sent"],
  ]);
  t.report.comparisons = comparisons;
  const r = await t.review(["H09", "H10"], { fromPeriod: 10 });
  assert.equal(r.coverage.months.length, 2);
  assert.equal(r.coverage.rules.H09.reasons.pendingReview, 1);
  assert.equal(r.cases.filter((c) => c.rules.includes("H09")).length, 0);
  assert.equal((await t.read(P, { journalId: "V1" })).totals.journals, 1);
  await t.view(
    "/contabilidad/librepaq",
    "origen",
    async (p) => {
      await visible(p, /pausa|pausado/i);
    },
    "lc-admin",
    1440,
    "lc",
  );
  await t.view("/integraciones/librecarga", "recepcion", async (p) => {
    await visible(p, /LibreCarga/);
  });
});

test("X03", async (t) => {
  const sept = "2026-09-28";
  const date = "2026-10-04";
  const bank =
    bankCatalog([[1, "cash"]]) +
    statementSql(1, 9, [
      [28, 1200, "COBRO-A"],
      [29, 500, "COBRO-B"],
    ]);
  const first = Array.from({ length: 11 }, (_, i) => {
    const n = 1100 + i,
      id = "REP-" + n;
    return (
      journal(
        id,
        n,
        date,
        "Cobro múltiple",
        [
          ["cash", 10000],
          ["customers", -10000],
        ],
        { type: "INGRESO", uuid: uid(n) },
      ) +
      doc(n, id, "RP" + n, date, 0, {
        type: "P",
        sent: true,
        paid: sept,
        xml: signed(n, uid(n + 100), 10000, { date: sept }),
      }) +
      groupMatch(source(1, 9, 0), id + "-0", id, 100)
    );
  }).join("");
  const dates = "2026-09-29";
  const xml = signed(1150, uid(1250), 10000, { date: dates, nodes: 5 });
  let next = 0;
  const second =
    journal(
      "MULTI-REP",
      1150,
      date,
      "Cinco nodos de pago",
      [
        ["cash", 50000],
        ["customers", -50000],
      ],
      { type: "INGRESO", uuid: uid(1150) },
    ) +
    doc(1150, "MULTI-REP", "RP1150", date, 0, {
      type: "P",
      sent: true,
      paid: dates,
      xml: xml.replaceAll(uid(1250), () => uid(1250 + next++)),
    }) +
    groupMatch(source(1, 9, 1), "MULTI-REP-0", "MULTI-REP", 500);
  t.seed(M0(false) + bank + first + second);
  const read = ask(
    t,
    "Rastrea los dos depósitos de septiembre que tienen complementos de octubre. ¿Cuánto quedó pendiente?",
  );
  const reconciliation = await t.client.read("lp_conciliacion_libro", {
    book: "traditional",
    year: 2026,
    statementId: statement(1, 9),
    version: 2,
  });
  const lines = reconciliation.lines;
  assert.equal(lines.length, 2);
  assert.deepEqual(
    lines.map((l) => [l.date, Number(l.amount), Number(l.applied), Number(l.remaining), l.journalIds.length]),
    [
      [sept, 1200, 1100, 100, 11],
      [dates, 500, 500, 0, 1],
    ],
  );
  const docs = await read(D, { type: "P", dateBasis: "issued", fromPeriod: 10, toPeriod: 10 });
  const paid = await read(D, { type: "P", dateBasis: "paid", fromPeriod: 9, toPeriod: 9 });
  assert.deepEqual(docs.rows, paid.rows);
  assert.equal(docs.matchedCount, 12);
  const all = docs.rows.flatMap((d) => d.payments);
  assert.equal(new Set(all.map((p) => p.invoice)).size, 16);
  assert.equal(
    all.reduce((n, p) => n + cents(p.paid), 0),
    160000,
  );
  for (const l of lines) {
    const related = docs.rows.filter((d) => d.journals.some((j) => l.journalIds.includes(j.journalId)));
    assert.equal(related.length, l.journalIds.length);
    assert.ok(
      related.every(
        (d) => d.issued === date && d.paid === l.date && d.payments.every((p) => p.paid_on === l.date),
      ),
    );
    assert.equal(
      related.flatMap((d) => d.payments).reduce((n, p) => n + cents(p.paid), 0),
      Number(l.applied) * 100,
    );
  }
  const r = await t.review(["H06"], { fromPeriod: 9, toPeriod: 9 });
  assert.equal(r.cases.length, 1);
  assert.equal(r.cases[0].amount, "100.00");
});
test("X04", async (t) => {
  const date = "2026-11-21";
  const more =
    account("bank2", "102.02", "Cuenta destino", "ACTIVO") +
    journal(
      "DA",
      50,
      date,
      "Primer depósito",
      [
        ["cash", 100000],
        ["customers", -100000],
      ],
      { ref: "FIC-1" },
    ) +
    journal(
      "DB",
      51,
      date,
      "Segundo depósito",
      [
        ["cash", 100000],
        ["customers", -100000],
      ],
      { ref: "FIC-2" },
    ) +
    journal(
      "TR",
      52,
      date,
      "Traspaso propio",
      [
        ["bank2", 50000],
        ["cash", -50000],
      ],
      { ref: "TRA-9" },
    ) +
    journal("COM", 53, date, "Comisión separada", [
      ["fees", 1000],
      ["cash", -1000],
    ]);
  const banks =
    bankCatalog([
      [1, "cash"],
      [2, "bank2"],
    ]) +
    statementSql(1, 11, [
      [21, 1000, "FIC-1", "DA-0"],
      [21, 1000, "FIC-2", "DB-0"],
      [21, -500, "TRA-9", "TR-1"],
      [21, -10, "COM", "COM-1"],
    ]) +
    statementSql(2, 11, [[21, 500, "TRA-9", "TR-0"]]);
  t.seed(M0(false) + more + banks);
  const read = ask(t, "Distingue depósitos del mismo importe, retiros propios y comisiones.");
  const filters = { accountId: "cash", minAmount: "1000", maxAmount: "1000" };
  assert.equal((await read(P, filters)).matchedCount, 2);
  assert.equal((await read(P, { ...filters, reference: "FIC-2" })).rows[0].journalId, "DB");
  const transfer = await read(P, { journalId: "TR", reference: "TRA-9" });
  assert.deepEqual(transfer.rows.map((line) => line.line.accountId).sort(), ["bank2", "cash"]);
  const file = await t.client.read(FILE, { journalId: "TR" });
  assert.equal(file.journals[0].matches.length, 2);
  const r = await t.review(["H01", "H06"]);
  assert.equal(r.cases.length, 0);
  const { totals } = await read(F);
  assert.equal(totals.period.revenue, "10000.00");
  assert.equal(totals.period.profit, "6890.00");
});
test("X05", async (t) => {
  t.seed(
    M0(false) +
      account("payable", "201.03", "Proveedor exterior", "PASIVO") +
      journal("JUL", 7, "2026-07-16", "Logística extranjera", [
        ["freight", 175000],
        ["payable", -175000],
      ]) +
      foreign(1300, "JUL", "2026-07-16", 10000) +
      journal(
        "OCT",
        8,
        "2026-10-02",
        "Liquidación invoice",
        [
          ["payable", 175000],
          ["cash", -175000],
        ],
        { ref: "EXT1300" },
      ) +
      bankCatalog([[1, "cash"]]) +
      statementSql(1, 10, [[2, -1750, "EXT1300", "OCT-1"]]),
  );
  const read = ask(t, "¿Qué respalda el pago de octubre si no veo la operación histórica en LibreCarga?");
  const range = { fromPeriod: 7, toPeriod: 10 };
  const d = await read(D, { ...range, folio: "EXT1300" });
  assert.deepEqual(
    [d.rows[0].issued, d.rows[0].satStatus, d.rows[0].mxn],
    ["2026-07-16", "not_applicable", "1750.00"],
  );
  const l = await read(L, { ...range, accountId: "payable" });
  assert.deepEqual(
    l.rows.map((m) => m.journalId),
    ["JUL", "OCT"],
  );
  assert.equal(l.totals.closing, "0.00");
  assert.equal((await read(F, range)).totals.period.profit, "-1750.00");
  const r = await t.review(["H02", "H10"], range);
  assert.equal(r.cases.length, 0);
  assert.equal(r.summary.totals.sourceInventoryConfirmed, false);
  assert.equal(r.coverage.status, "partial");
  await withOrigin(t, async (query) => {
    for (const m of [7, 10]) assert.equal((await query(m)).revisados, 0);
  });
});
test("X06", async (t) => {
  t.seed(
    M1() +
      journal(
        "AJ13",
        1,
        "2026-12-31",
        "Ajuste de cierre",
        [
          ["vat", 300],
          ["cash", -300],
        ],
        { period: 13 },
      ),
  );
  ask(t, "Revisa el ejercicio completo. Indica qué meses tienen evidencia suficiente y separa los ajustes.");
  const r = await t.review(undefined, { fromPeriod: 1, toPeriod: 13 });
  assert.equal(r.coverage.status, "partial");
  assert.equal(r.coverage.months.length, 13);
  assert.deepEqual(
    r.coverage.months.filter((m) => m.closing).map((m) => m.period),
    [13],
  );
  assert.equal(r.coverage.months[12].rules.H10.reasons.closingPeriod, 1);
  assert.equal(r.coverage.months[12].rules.H01.evaluated, 1);
  assert.ok(r.coverage.missing.includes("H12"));
  assert.equal(r.cases.filter((c) => c.rules.includes("H01")).length, 1);
  assert.deepEqual(r.cases.find((c) => c.rules.includes("H08")).months, [11, 12, 13]);
  const nov = await t.review(["H01", "H02"]);
  assert.equal(nov.summary.ledgerVersion, r.summary.ledgerVersion);
  assert.equal(nov.cases[0].caseId, r.cases.find((c) => c.rules.includes("H01")).caseId);
});
test("X07", async (t) => {
  t.seed(M1());
  ask(t, "Abre el soporte del flete repetido y verifica la evidencia que puede revisar cada persona.");
  const r = await t.review(["H01", "H02"]);
  const proof = r.cases[0].evidence;
  const targets = [
    [proof.find((e) => e.journalId === "G1"), "gasto", /Flete de noviembre/],
    [proof.find((e) => e.uuid === uid(3)), "boveda", /F001|Flete de noviembre/],
    [proof.find((e) => e.sourceId), "banco", /3,480\.00/],
  ];
  for (const [role, width] of [
    ["lp-contador", 1440],
    ["lp-owner", 390],
  ]) {
    for (const [e, label, pattern] of targets) {
      assert.ok(e.url, label);
      assert.doesNotMatch(e.url, /token|confirmar|firmar|accion|download|autorizar|timbrar/i);
      await t.view(
        e.url,
        label,
        async (p) => {
          await visible(p, pattern);
          assert.equal(await p.locator('input[type="password"]').count(), 0);
        },
        role,
        width,
      );
    }
  }
});
test("X08", async (t) => {
  const { compararAuditorias } = await import("./consumer.mjs");
  t.seed(M1());
  ask(t, "Compara los dos cortes de QA. Distingue diferencias nuevas, persistentes y ausentes.");
  const rules = ["H01", "H02", "H08"];
  const before = await t.review(rules);
  const second =
    M0(false, { feeSupport: false }) +
    repeatFreight(true) +
    bankCatalog([[1, "cash"]]) +
    statementSql(1, 11, [
      [8, 4640, "C1", "C1-0"],
      [12, -3480, "G1", "G1-2"],
      [12, -3480, "G3", "G3-2"],
      [19, -116, "G2", "G2-2"],
      [25, -250, "T1", "T1-1"],
    ]);
  t.seed(second, null, "Segunda prestación comprobada y comisión sin soporte");
  const after = await t.review(rules);
  const diff = compararAuditorias([before.details], [after.details]);
  assert.equal(diff.comparable, true);
  assert.equal(diff.nuevos.length, 1);
  assert.equal(diff.persistentes.length, 1);
  assert.deepEqual(diff.ausentes, [before.cases.find((e) => e.rules.includes("H01")).caseId]);
  t.modify("DELETE FROM lc_mappings WHERE key='role:unapplied_payment'", "Cobertura distinta");
  const absent = await t.review(rules);
  const diff2 = compararAuditorias([after.details], [absent.details]);
  assert.equal(diff2.comparable, false);
  assert.equal(diff2.ausentes.length, 0);
  assert.equal(diff2.sinConfirmar.length, 1);
  t.report.comparisons = [diff, diff2];
});
