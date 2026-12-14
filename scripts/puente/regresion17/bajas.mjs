import { assert, date, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
const a = lc(`
SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','2026-11-20',1,'Transferencia','AD-NOV',b,NULL,NULL,gen_random_uuid());
RESET ROLE;
${out("orig", "lp_source(o,'advance',x::text,cut)")}${out("id", "x")}
${out("antes", "(lp_balances(o,lastday)->'banks')")}
SET LOCAL ROLE authenticated;
PERFORM cancelar_anticipo_proveedor(x,'Diciembre baja de anticipo de prueba');
RESET ROLE;
${out("baja", "lp_source(o,'advance',x::text,cut)")}
${out("nov", "(lp_balances(o,lastday)->'banks')")}${out("dic", "(lp_balances(o,today)->'banks')")}
${out("hoy", "today")}`);
const { ctx, seed } = mappings([["role:advance_supplier", "120-71-001", "ACTIVO"]]);
const p = event("advance", a.id, a.orig), q = { ...event("advance", a.id, a.baja, 2), previous_poliza_id: "p" };
assert.equal(q.data.state, "cancelled");
assert.equal(date(q), a.hoy);
assert.throws(() => plan(q, ctx, a.orig.date), /anterior/);
for (const dt of [a.hoy]) {
  const rev = plan(q, { ...ctx, previousJournalDate: a.orig.date }, dt);
  const data = lp(
    ingest(p) + review(p, plan(p, ctx)) + ingest(q) + review(q, rev) + out("status", "(ack->>'status')") +
      out("nov", "(lc_balances(c,period_end)->'banks')") + out("dic", "(lc_balances(c,'" + a.hoy + "')->'banks')"),
    seed,
  );
  assert.deepEqual([data.nov, data.dic], [a.nov, a.dic]);
  log("ANTICIPO-BAJA", {
    hoy: a.hoy,
    fechaEnEvento: q.data.cancelledOn ?? null,
    sugerida: date(q),
    elegida: dt,
    lc: [a.antes, a.nov, a.dic],
    lp: data,
  });
}
