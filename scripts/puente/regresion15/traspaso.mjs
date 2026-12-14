import {
  assert,
  event,
  id,
  ingest,
  lc,
  log,
  lp,
  mappings,
  out,
  plan,
  review,
  state,
} from "../regresion17/lib.mjs";
const a = lc(`
INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES(n,o,'Auxiliar','BBVA','MXN',0,'2026-11-01');
SET LOCAL ROLE authenticated;
x:=registrar_traspaso_bancario(b,n,'2026-11-20',30,1,3,'Prueba traslado','REF-NOV',gen_random_uuid());
RESET ROLE;
${out("original", "lp_source(o,'transfer',x::text,cut)")}
${out("id", "x")}
${out("before", "(lp_balances(o,lastday)->'banks')")}
SET LOCAL ROLE authenticated;
PERFORM cancelar_traspaso_bancario(x,'Cancelación del movimiento bancario en diciembre');
RESET ROLE;
${out("cancel", "lp_source(o,'transfer',x::text,cut)")}
${out("afterNov", "(lp_balances(o,lastday)->'banks')")}
${out("afterDec", "(lp_balances(o,today)->'banks')")}
${out("dec", "today")}`);
const { ctx, seed } = mappings([["bank:" + a.original.targetBankId, "102-71-001", "ACTIVO"], [
  "role:fee",
  "601-71-001",
  "GASTOS",
]]);

const q = event("transfer", a.id, a.cancel);
a.nov = a.afterNov;
a.dic = a.afterDec;
const original = event(q.kind, "prior:" + q.source, q.data.priorMovement);
assert.equal(original.data.state, "active");
const first = plan(original, ctx);
const reverse = plan(
  { ...q, previous_poliza_id: "p" },
  { ...ctx, previousJournalDate: original.data.date },
  q.data.cancelledOn,
);
const code = ingest(q) + state("waiting") +
  out("before", "(select count(*) from polizas where company_id=c)") +
  ingest(q) +
  out(
    "pairs",
    "(select count(*) from lc_proposals where company_id=c and source='prior:'||'" + q.source + "')",
  ) +
  review(original, first).replace(
    "'" + original.id + "'",
    "(select paired_event from lc_proposals where id=ev)",
  ) +
  state("ready") + review(q, reverse) + state("done") +
  out("nov", "lc_balances(c,period_end)->'banks'") + out("dic", "lc_balances(c,current_date)->'banks'") +
  ingest({ ...q, id: id(), version: q.version + 1 }) + state("again") +
  out("after", "(select count(*) from polizas where company_id=c)");
const res = lp(code, seed);
assert.equal(res.waiting.status, "blocked");
assert.equal(res.pairs, 1);
assert.equal(res.ready.status, "pending");
assert.equal(res.done.status, "approved");
assert.equal(res.again.status, "linked");
assert.equal(res.after - res.before, 2);
assert.equal(res.nov, a.nov);
assert.equal(res.dic, a.dic);
const missing = lp(ingest({ ...q, data: { ...q.data, priorMovement: undefined } }) + state("missing"), seed);
assert.equal(missing.missing.status, "blocked");
log("AF-05", res);
