import {
  assert,
  event,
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
const payment = (dt) =>
  `SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','${dt}',1,'Transferencia','AD-CENT',b,NULL,NULL,gen_random_uuid());
RESET ROLE;`;
const { ctx, seed } = mappings([["role:advance_supplier", "120-71-001", "ACTIVO"]]);

const a = lc(`${payment("2026-11-20")}
${out("id", "x")} ${out("advance", "lp_source(o,'advance',x::text,cut)")}
SET LOCAL ROLE authenticated;
PERFORM devolver_anticipo_proveedor(x,10,'2026-11-23',b,'R-AUD','Devolución completa de prueba','Bancario');
RESET ROLE;
${out("refund", "lp_source(o,'advance_refund',x::text,cut)")} ${
  out("banks", "lp_balances(o,lastday)->'banks'")
}`);
const p = event("advance", a.id, a.advance), q = event("advance_refund", a.id, a.refund);
for (const control of [true, false]) {
  const result = lp(
    ingest(p) +
      (control ? review(p, plan(p, ctx)) : "PERFORM lc_review(c,ev,'reject','Revisar banco',null,'[]');") +
      state("anticipo") + ingest(q) + "BEGIN " + review(q, plan(q, ctx)) +
      ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` + state("devolucion") +
      out("banco", "lc_balances(c,period_end)->'banks'") +
      out("auxiliar", "(SELECT sum(cargo-abono) FROM poliza_movements WHERE account_id='cross_120-71-001')"),
    seed,
  );
  assert.equal(result.banco, a.banks);
  if (!control) assert.equal(result.error, "LC_ADVANCE_PENDING");
  else assert.equal(result.auxiliar, 0);
  log(control ? "control" : "anticipo-rechazado", { bancoLC: a.banks, lp: result });
}
