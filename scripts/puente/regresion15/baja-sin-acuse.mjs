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
SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','2026-11-20',1,'Transferencia','Baja previa',b,NULL,NULL,gen_random_uuid());
PERFORM cancelar_anticipo_proveedor(x,'Cancelado en diciembre antes de sincronizar');
RESET ROLE;
${out("fuente", "x")}${
  out("lista", "(SELECT jsonb_agg(status) FROM lp_outbox WHERE org=o AND kind='advance' AND source=x::text)")
}
${out("datos", "lp_source(o,'advance',x::text,cut)")}
${out("nov", "lp_balances(o,lastday)->'banks'")}${out("dic", "lp_balances(o,today)->'banks'")}`);
const q = event("advance", a.fuente, a.datos);
const { ctx, seed } = mappings([["role:advance_supplier", "120-88-105", "ACTIVO"]]);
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
const closed = lp(
  `INSERT INTO period_locks(company_id,ejercicio,periodo,is_locked) VALUES(c,2026,11,true)
     ON CONFLICT(company_id,ejercicio,periodo) DO UPDATE SET is_locked=true;` +
    ingest(q) + state("locked") + out("pair", "(select paired_event from lc_proposals where id=ev)"),
  seed,
);
assert.equal(closed.locked.status, "blocked");
assert.match(closed.locked.reason, /cerrado/);
assert.equal(closed.pair, null);
log("AF-05", { ...res, closed });
