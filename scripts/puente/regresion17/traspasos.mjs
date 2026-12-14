import { assert, date, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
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
const p = event("transfer", a.id, a.original),
  q = { ...event("transfer", a.id, a.cancel, 2), previous_poliza_id: "p" };
assert.equal(a.original.state, "active");
assert.equal(q.data.state, "cancelled");
assert.equal(date(q), a.dec);
assert.throws(() => plan(q, { ...ctx, previousJournalDate: a.original.date }, a.original.date), /anterior/);
const first = plan(p, ctx), rev = plan(q, { ...ctx, previousJournalDate: a.original.date }, a.dec);
const bad = { ...rev, poliza: { ...rev.poliza, fecha: a.original.date } };
const resp = lp(
  `${ingest(p)} ${review(p, first)}
${out("firstNov", "(lc_balances(c,period_end)->'banks')")}
${ingest(q)} ${state("review")} BEGIN ${review(q, bad)}
 RAISE EXCEPTION 'Aceptó una fecha anterior'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_REVERSAL_DATE' THEN RAISE; END IF; END;
 ${review(q, rev)}
${out("status", "(ack->>'status')")}
${out("afterNov", "(lc_balances(c,period_end)->'banks')")}
${out("afterDec", "(lc_balances(c,'" + a.dec + "')->'banks')")}`,
  seed,
);
log("TRASPASO", {
  fechaReal: a.dec,
  fechaEnEvento: q.data.cancelledOn ?? null,
  fechaSugerida: date(q),
  lc: [a.before, a.afterNov, a.afterDec],
  lp: resp,
});
assert.deepEqual([resp.firstNov, resp.afterNov, resp.afterDec], [a.before, a.afterNov, a.afterDec]);
