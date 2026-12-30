import assert from "node:assert/strict";
import { test, allPages, P, D, L, T, FILE, M0, denied } from "./scenario.mjs";
import { period } from "./client.mjs";
import { A, account, doc, journal, uid, repXml } from "./fixtures.mjs";
import { bankCatalog, statementSql, statement, source } from "./banks.mjs";
import { draft, rebuilt, candidates } from "./rebuild.mjs";

export function historical(count = 783) {
  return (
    account("historical", "001", "Auxiliar enero agosto", "ACTIVO", { sat: "107.01" }) +
    `INSERT INTO polizas(id,company_id,tipo,folio,fecha,ejercicio,periodo,concepto,origin,review_status)
      SELECT 'h'||i,'${A}','DIARIO',i+100,'2026-01-01'::date+(i%230),2026,extract(month from '2026-01-01'::date+(i%230)),
        CASE WHEN i<=100 THEN 'Muestra cien común' ELSE 'Muestra especial' END,'MANUAL','APROBADA' FROM generate_series(1,${count})i;
    INSERT INTO poliza_movements(id,poliza_id,account_id,account_code,account_name,cargo,abono,referencia)
      SELECT 'h'||i||'-'||a.id,'h'||i,a.id,a.code,a.name,CASE WHEN a.id='historical' THEN i/100.0 ELSE 0 END,
       CASE WHEN a.id='capital' THEN i/100.0 ELSE 0 END,'ref'||i
      FROM generate_series(1,${count})i CROSS JOIN accounts a WHERE a.company_id='${A}' AND a.id IN ('capital','historical');`
  );
}
export async function verifyHistory(t) {
  const { rows, pages } = await allPages(
    t.client,
    L,
    { ...period, fromPeriod: 1, toPeriod: 8, accountId: "historical", limit: 100 },
    "movementId",
    8,
  );
  assert.equal(rows.length, 783);
  const indexed = new Map(rows.map((r) => [r.movementId, r.debit]));
  for (let i = 1; i <= 783; i++) assert.equal(indexed.get("h" + i + "-historical"), (i / 100).toFixed(2));
  assert.equal(pages.at(-1).totals.debit, "3069.36");
  assert.equal(rows.at(-1).balance, "3069.36");
  assert.equal(t.db("select sum(cargo) from poliza_movements where account_id='historical'"), "3069.36");
}
test("I01", async (t) => {
  t.seed();
  const answer = await t.read(P, {
    accountId: "customers",
    origin: "MANUAL",
    minAmount: "5000",
    maxAmount: "11600.00",
  });
  assert.deepEqual(
    answer.rows.map((x) => x.journalId),
    ["V1", "C1"],
  );
  assert.deepEqual(
    answer.rows.map((x) => x.debit),
    ["11600.00", "5280.00"],
  );
  assert.equal(answer.totals.accountDebit, "11600.00");
  assert.equal(answer.totals.accountCredit, "4640.00");
  assert.deepEqual(
    (await t.read(P, { type: "INGRESO", accountId: "customers" })).rows.map((x) => x.journalId),
    ["C1"],
  );
});
test("I02", async (t) => {
  t.seed(
    M0() +
      historical(101) +
      `INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code,currency)
      SELECT 'acct'||i,'${A}','109-'||i,'Cuenta '||i,'ACTIVO','DEUDORA',1,true,'109.01','MXN' FROM generate_series(1,101)i;`,
  );
  for (const [text, n] of [
    ["sin coincidencias", 0],
    ["cien común", 100],
    ["Muestra", 101],
  ]) {
    const batch = await allPages(
      t.client,
      P,
      { ...period, fromPeriod: 1, text, limit: 100 },
      "journalId",
      n === 101 ? 2 : 1,
    );
    assert.equal(batch.total, n);
    assert.equal(batch.pages[0].rows.length, Math.min(n, 100));
    assert.ok(batch.pages.every((p) => p.totals.debit === ((n * (n + 1)) / 200).toFixed(2)));
  }
  const accounts = await allPages(t.client, "lp_consultar_cuentas", { prefix: "109", limit: 100 }, "id", 2);
  assert.equal(accounts.total, 101);
  t.seed(M0() + rebuilt(t.g.owner) + candidates(), null, "Candidatos de reconstrucción");
  assert.equal(
    (
      await allPages(
        t.client,
        "lp_candidatos_reconstruccion",
        { year: 2026, bookId: draft.bookId, statementId: statement(1, 11), version: 2, limit: 100 },
        "movement",
        2,
      )
    ).total,
    101,
  );
});
test("I03", async (t) => {
  t.seed(M0() + historical());
  await verifyHistory(t);
});
const multi = () =>
  journal(
    "MULTI",
    20,
    "2026-11-13",
    "Compra con tres CFDI",
    [
      ["freight", 2100, uid(61)],
      ["freight", 3400],
      ["cash", -5500],
    ],
    { uuid: uid(60) },
  ) +
  doc(60, null, "A6", "2026-11-13", 1100) +
  doc(61, null, "B6", "2026-11-13", 2100) +
  doc(62, null, "C6", "2026-11-13", 2300) +
  `INSERT INTO poliza_cfdis(id,company_id,poliza_id,cfdi_uuid)VALUES('relation','${A}','MULTI','${uid(62)}');`;
test("I04", async (t) => {
  t.seed(M0() + multi());
  const args = { accountId: "freight", text: "tres CFDI" };
  const rows = await t.read(P, args);
  assert.equal(rows.matchedCount, 1);
  assert.equal(rows.rows[0].selectedLines, 2);
  assert.equal(rows.totals.debit, "55.00");
  assert.equal(rows.rows[0].documentCount, 3);
  const detail = await t.read(P, { ...args, journalId: "MULTI" });
  assert.deepEqual(detail.rows.map((r) => r.line.debit).sort(), ["21.00", "34.00"]);
  assert.equal(new Set(detail.rows[0].documents.map((d) => d.uuid)).size, 3);
  const linked = await t.read(D, { journalId: "MULTI" });
  assert.equal(linked.totals.byCurrency.MXN, "55.00");
});
test("I05", async (t) => {
  t.seed(
    M0() +
      doc(70, null, "G01", "2026-11-05", 115000, { status: "DESCONOCIDO" }) +
      `INSERT INTO sat_checks(company_id,doc,uuid,checked_at,status,source)
      VALUES('${A}','d-3','${uid(3)}','2026-11-25T17:00Z','VIGENTE','manual');`,
  );
  const matches = await t.read(D, {
    counterparty: "BBB010101BBB",
    text: "Flete",
    type: "I",
    currency: "MXN",
    method: "PUE",
    status: "VIGENTE",
    direction: "RECIBIDO",
  });
  assert.deepEqual(
    matches.rows.map((d) => d.uuid),
    [uid(3)],
  );
  assert.equal(matches.rows[0].satSource, "manual");
  assert.equal(Date.parse(matches.rows[0].satCheckedAt), Date.parse("2026-11-25T17:00Z"));
  const unknown = await t.read(D, { uuid: uid(70) });
  assert.equal(unknown.rows[0].satStatus, "DESCONOCIDO");
  assert.equal(unknown.rows[0].satCheckedAt, null);
});
test("I06", async (t) => {
  t.seed(M0() + doc(73, null, "F001", "2026-11-18", 348000, { tax: "CCC010101CCC" }));
  const page = await t.read(D, { folio: "F001" });
  assert.deepEqual(
    page.rows.map((r) => r.uuid),
    [uid(3), uid(73)],
  );
  assert.equal(new Set(page.rows.map((r) => r.issuer)).size, 2);
  const absent = await t.read(D, { folio: "AUSENTE" });
  assert.equal(absent.matchedCount, 0);
  assert.equal(absent.coverage.universe, 5);
});
test("I07", async (t) => {
  const paid = "2026-10-30";
  t.seed(
    M0() +
      doc(74, null, "REP7", "2026-11-02", 0, { type: "P", paid, xml: repXml(uid(1), 60000, { date: paid }) }),
  );
  const issued = await t.read(D, { uuid: uid(74), dateBasis: "issued" });
  const wrong = await t.read(D, { uuid: uid(74), dateBasis: "paid" });
  const october = await t.read(D, { uuid: uid(74), dateBasis: "paid", fromPeriod: 10, toPeriod: 10 });
  assert.equal(wrong.matchedCount, 0);
  assert.deepEqual(issued.rows, october.rows);
  assert.equal(october.rows[0].paid, paid);
  assert.equal(issued.rows[0].issued, "2026-11-02");
  assert.deepEqual(
    issued.rows[0].payments.map((p) => p.paid),
    ["600.00"],
  );
  t.modify(
    doc(75, null, "REP8", "2026-11-02", 0, {
      type: "P",
      paid,
      xml: repXml(uid(1), 500, { date: paid, nodes: 101 }),
    }),
    "REP con 101 aplicaciones",
  );
  const summary = await t.read(D, { uuid: uid(75), dateBasis: "issued" });
  assert.equal(summary.rows[0].paymentCount, 101);
  assert.equal(summary.rows[0].payments.length, 100);
  const apps = await allPages(
    t.client,
    D,
    {
      ...period,
      uuid: uid(75),
      dateBasis: "issued",
      detail: "payments",
      limit: 100,
      dataVersion: summary.dataVersion,
    },
    "ordinal",
    2,
  );
  assert.equal(apps.total, 101);
  assert.equal(apps.rows.at(-1).paid, "5.00");
  await t.fail(D, { detail: "payments" }, -32602);
});
test("I08", async (t) => {
  const cases = [
    ["2026-11-01T00:05:00-06:00", "2026-11-01"],
    ["2026-11-01T04:59:00Z", "2026-10-31"],
    ["2026-11-01", "2026-11-01"],
    ["2027-01-01T01:00:00Z", "2026-12-31"],
    ["2027-01-01", "2027-01-01"],
    ["2026-11-03", "2026-10-31"],
  ];
  t.seed(
    M0() +
      cases
        .map(([date], i) =>
          doc(80 + i, null, "H" + i, date, 100, i === 5 ? { type: "N", paid: "2026-10-31" } : {}),
        )
        .join(""),
  );
  for (const [i, [source, expected]] of cases.entries()) {
    const created = t.db(
      `select (extract(epoch from created_at)*1000)::bigint from cfdi_documents where id='d-${80 + i}'`,
    );
    assert.equal(Number(created), Date.parse(source.includes("T") ? source : source + "T12:00:00Z"));
    const m = Number(expected.slice(5, 7)),
      year = Number(expected.slice(0, 4));
    const r = await t.read(D, { year, fromPeriod: m, toPeriod: m, uuid: uid(80 + i), dateBasis: "vault" });
    assert.equal(r.rows[0].vaultDate, expected);
    assert.equal(
      t.db(
        `select erp_cfdi_day(tipo_comprobante,fecha_pago,fecha,xml_raw) from cfdi_documents where id='d-${80 + i}'`,
      ),
      expected,
    );
  }
});
test("I09", async (t) => {
  t.seed(
    M0() +
      ["I", "E", "T", "I", "P"]
        .map((type, i) =>
          doc(90 + i, null, "K" + i, "2026-11-01", i === 4 ? 0 : 10000, {
            type,
            status: i === 3 ? "CANCELADO" : "VIGENTE",
            method: i === 0 ? "PPD" : "PUE",
          }),
        )
        .join(""),
  );
  const res = await t.read(D, { pending: "yes" });
  assert.deepEqual(res.rows.map((x) => x.uuid).sort(), [uid(90), uid(91)]);
  const archive = (await t.read(D, { uuid: uid(94) })).rows[0];
  assert.equal(archive.pendingAccounting, false);
  assert.equal(archive.journalCount, 0);
  assert.equal(archive.total, "0.00");
  assert.equal(t.db("select count(*) from erp27_rep_transfers"), "0");
});
test("I10", async (t) => {
  t.seed(M0() + multi() + doc(69, null, "Z01", "2026-11-13", 5500));
  for (const [n, via] of [
    [61, "line"],
    [62, "relation"],
  ]) {
    const r = await t.read(D, { uuid: uid(n) });
    assert.deepEqual(r.rows[0].journals[0].via, [via]);
    assert.equal(r.rows[0].journals[0].journalId, "MULTI");
    assert.equal((await t.read(P, { uuid: uid(n) })).matchedCount, 1);
  }
  assert.equal((await t.read(D, { uuid: uid(69) })).rows[0].journalCount, 0);
});
test("I11", async (t) => {
  t.seed(
    M0(false) + bankCatalog([[1, "cash"]]) + statementSql(1, 10, [[31, -3480, "G1", "G1-2"]], "MXN", 20000),
  );
  const line = await t.client.read("lp_conciliacion_libro", {
    book: "traditional",
    year: 2026,
    statementId: statement(1, 10),
    version: 2,
  });
  assert.equal(line.lines[0].date, "2026-10-31");
  const r = await t.client.read(FILE, { sourceId: source(1, 10, 0) });
  assert.equal(r.journals[0].journalId, "G1");
  assert.equal(r.journals[0].month, 11);
  assert.equal(r.documents[0].uuid, uid(3));
  await t.view(r.journals[0].url, "poliza", async (p) => {
    await p.getByText("Flete de noviembre").first().waitFor();
  });
  await t.view(r.documents[0].url, "comprobante", async (p) => {
    await p
      .getByText(/F001|Flete de noviembre/)
      .first()
      .waitFor();
    assert.ok(p.url().includes(uid(3)) || (await p.locator("body").innerText()).includes(uid(3)));
  });
});
test("I12", async (t) => {
  t.seed();
  const { nextCursor } = await t.read(P, { limit: 2 });
  await t.fail(P, { limit: 2, cursor: nextCursor, origin: "MANUAL" }, "MCP_CURSOR");
  await t.fail(P, { fromPeriod: 12, toPeriod: 11 }, -32602);
  await t.fail(P, { minAmount: "20", maxAmount: "10" }, -32602);
  await t.fail(P, { limit: 101 }, -32602);
  await denied(t.client.raw("lp_recepcion_bancaria", { year: 2026, month: 13 }), -32602);
  await t.fail(D, { fromPeriod: 13, toPeriod: 13 }, -32602);
  assert.equal((await t.read(T, { fromPeriod: 13, toPeriod: 13 })).coverage.status, "complete");
});
