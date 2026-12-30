import assert from "node:assert/strict";
import { P, T, F, Q, H, M0, allPages } from "./scenario.mjs";
import { A, uid, org, account, money } from "./fixtures.mjs";
import { historical, verifyHistory } from "./investigation.mjs";
import { source, bankCatalog, statementSql } from "./banks.mjs";
import { period } from "./client.mjs";
import { withOrigin } from "./paired.mjs";

const every = { ...period, fromPeriod: 1, toPeriod: 11 };
const annual = { ...every, toPeriod: 12 };
function volume() {
  const accounts = [
    [1, "cash", "MXN"],
    [2, "b2", "MXN"],
    [3, "b3", "MXN"],
    [4, "b4", "USD"],
    [5, "b5", "USD"],
  ];
  let data = M0(false) + historical();
  for (const [n, key, currency] of accounts.slice(1))
    data += account(key, "102.0" + n, "Banco " + n, "ACTIVO", { currency });
  data += bankCatalog(accounts);
  const expected = new Map();
  const total = { MXN: 0, USD: 0 };
  const monthly = Array(12).fill(0);
  let count = 0;
  for (const [n, , currency] of accounts) {
    let opening = 0;
    for (let m = 1; m <= 11; m++) {
      const lines = [];
      const size = count++ < 21 ? 29 : 28;
      for (let i = 0; i < size; i++) {
        const amount = 1000 + expected.size * 3;
        lines.push([(i % 28) + 1, amount / 100, "V-" + n + "-" + m + "-" + i]);
        expected.set(source(n, m, i), [currency, money(amount)]);
        monthly[m]++;
        total[currency] += amount;
      }
      data += statementSql(n, m, lines, currency, opening / 100);
      opening += lines.reduce((n, l) => n + Math.round(l[1] * 100), 0);
    }
  }
  assert.equal(count, 55);
  assert.equal(expected.size, 1561);
  const origin = `SELECT set_config('request.jwt.claims',json_build_object('sub',id,'role','authenticated')::text,true) FROM auth.users WHERE email='lc-admin@puente.example.test';
SET LOCAL ROLE postgres;

INSERT INTO clientes(id,organization_id,nombre,email)
  VALUES('00006000-0000-4000-9000-000000818181','${org}','QA volumen','ventas@example.test');
INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,subtotal,iva,total,moneda,
  metodo_pago,tipo_cambio,fecha_emision,fecha_vencimiento,estado,ambiente)
SELECT ('00006000-0000-4000-9000-'||lpad((910000+i)::text,12,'0'))::uuid,'${org}','00006000-0000-4000-9000-000000818181','Cliente de prueba','BBB010101BBB','VOL-'||i,
    i/100.0,0,i/100.0,'MXN','PPD',1,make_date(2026,1+(i-1)%11,1),'2026-12-31','Borrador','sandbox' FROM generate_series(1,1466)i ORDER BY i;
UPDATE lp_outbox SET id=replace(source,'-00000091','-00000090')::uuid,
  payload=jsonb_build_object('date',f.fecha_emision,'currency','MXN','amount',f.total),
  created_at='2026-11-30',next_attempt='2026-12-31'
 FROM facturas f WHERE f.organization_id=lp_outbox.org AND f.id::text=lp_outbox.source AND lp_outbox.kind='sale';
RESET ROLE;`;
  return { data, origin, expected, monthly, total: { MXN: money(total.MXN), USD: money(total.USD) } };
}
async function originCensus(t) {
  const ids = new Set();
  const offset0 = Number(t.db("select min(version) from lp_outbox", "lc")) - 1;
  await withOrigin(t, async (query) => {
    for (let m = 1; m <= 11; m++) {
      let offset = 0;
      while (offset !== null) {
        const r = await query(m, offset);
        assert.equal(r.eventos.length, r.revisados);
        for (const e of r.eventos) {
          const version = Number(e.version) - offset0;
          assert.ok(version >= 1 && version <= 1466);
          assert.equal(((version - 1) % 11) + 1, m);
          assert.equal(e.cola, "queued");
          assert.equal(e.intentos, 0);
          assert.equal(e.evento, uid(900000 + version));
          assert.ok(!ids.has(e.evento));
          ids.add(e.evento);
        }
        offset = r.siguienteOffset;
      }
    }
  });
  assert.equal(ids.size, 1466);
}
async function bench(t, v) {
  const sessions = await Promise.all([
    t.access("primary"),
    t.access("next"),
    t.access("prepare"),
    t.access("oauth-read", await t.app.token(t.g.oauth.id, false)),
    t.access("oauth-prep", await t.app.token(t.g.oauth.id, true)),
  ]);
  const classes = [
    [
      "page",
      2000,
      (c, i) => c.read(P, { ...every, accountId: "historical", limit: 50, reference: "ref" + (1 + (i % 7)) }),
      (r) => assert.ok(r.rows.length && r.rows.length <= 50),
    ],
    [
      "report",
      5000,
      (c, i) => c.read(i % 2 ? T : F, every),
      (r) => assert.equal(r.totals.finalDifference, "0.00"),
    ],
    [
      "monthly",
      30000,
      (c, i) => c.read(H, { ...period, fromPeriod: 1 + (i % 11), toPeriod: 1 + (i % 11) }),
      (r, i) => assert.equal(r.coverage.rules.H06.findings, v.monthly[1 + (i % 11)]),
    ],
  ];
  const result = {};
  for (const [name, limit, request, check] of classes) {
    const durations = [];
    for (let round = -1; round < 6; round++) {
      await Promise.all(
        sessions.map(async (c, i) => {
          const j = 5 * Math.max(0, round) + i;
          const start = performance.now(),
            r = await request(c, j),
            duration = Math.ceil(performance.now() - start);
          check(r, j);
          if (round >= 0) durations.push(duration);
        }),
      );
    }
    assert.equal(durations.length, 30);
    durations.sort((a, b) => a - b);
    const p95 = durations[Math.ceil(0.95 * durations.length) - 1];
    result[name] = { sessions: 5, p95, limit, durations };
    t.report.performance = result;
    console.log("p95", name, p95, "ms");
  }
  for (const { p95, limit } of Object.values(result))
    assert.ok(p95 <= limit, "Se excedió el objetivo de latencia " + p95 + " > " + limit);
}
export async function volumeTest(t) {
  const v = volume();
  t.seed(v.data, v.origin, "V · 5 bancos, 55 estados, 1561 líneas, 783 partidas y 1466 eventos");
  const records = t.report.snapshots[0].rows;
  assert.equal(records[0].bank_statement_lines, 1561);
  assert.equal(records[1].lp_outbox, 1466);
  assert.equal(
    t.db(`select count(*) from erp27_bank_evidence where company_id='${A}' AND payload->>'status'='verified'`),
    "55",
  );
  await verifyHistory(t);
  const journals = await allPages(
    t.client,
    P,
    { ...every, accountId: "historical", limit: 100 },
    "journalId",
    8,
  );
  assert.equal(journals.rows.length, 783);
  const trial = await allPages(t.client, T, { ...every, limit: 7 }, "accountId", 3);
  assert.equal(trial.rows.length, 15);
  assert.equal(trial.rows.filter((a) => a.currency === "USD").length, 2);
  assert.equal(trial.rows.find((a) => a.code === "001").closing, "3069.36");
  assert.equal(trial.pages[0].totals.finalDifference, "0.00");
  console.log("V · contabilidad verificada");
  const start = performance.now();
  const audit = await allPages(t.client, H, { ...annual, limit: 100 }, "caseId");
  const details = await allPages(t.client, Q, { ...annual, limit: 100, dataVersion: audit.version }, "caseId");
  t.report.annualMs = Math.round(performance.now() - start);
  assert.deepEqual(
    audit.rows.map((c) => c.caseId),
    details.rows.map((c) => c.caseId),
  );
  const found = new Set();
  for (const c of details.rows.filter((x) => x.rules.includes("H06"))) {
    const id = c.evidence[0].sourceId;
    assert.deepEqual([c.currency, c.amount], v.expected.get(id));
    assert.ok(!found.has(id));
    found.add(id);
  }
  assert.equal(found.size, 1561);
  const totals = details.pages[0].totals;
  assert.equal(totals.exposureByCurrency.USD, v.total.USD);
  assert.equal(Number(totals.exposureByCurrency.MXN), Number(v.total.MXN) + 250);
  t.report.volume = {
    lines: found.size,
    nominal: v.total,
    details: details.rows.length,
    pages: details.pages.length,
  };
  console.log("V · auditoría anual", t.report.annualMs, "ms");
  await originCensus(t);
  console.log("V · cola verificada");
  await bench(t, v);
}
