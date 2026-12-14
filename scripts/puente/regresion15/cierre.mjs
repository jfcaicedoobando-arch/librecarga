import { assert, event, ingest, lc, log, lp, mappings, out, plan, review } from "../regresion17/lib.mjs";
const a = lc(`
SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','2026-11-20',1,'Transferencia','REACT',b,NULL,NULL,gen_random_uuid());
RESET ROLE;
${out("id", "x")} ${out("original", "lp_source(o,'advance',x::text,cut)")}
SET LOCAL ROLE authenticated; PERFORM cancelar_anticipo_proveedor(x,'Cancelación de prueba en otro mes'); RESET ROLE;
${out("cancelacion", "lp_source(o,'advance',x::text,cut)")}`);
const { ctx, seed } = mappings([["role:advance_supplier", "120-90-555", "ACTIVO"]]);
const p = event("advance", a.id, a.original),
  q = event("advance", a.id, a.cancelacion, 2),
  first = plan(p, ctx);
const v = lp(
  ingest(p) + review(p, first) + ingest(q) +
    out("day", "(SELECT day FROM lc_closing_exceptions WHERE company_id=c AND event_id=ev)"),
  seed,
);
assert.equal(v.day, a.cancelacion.cancelledOn);
assert.ok(v.day > "2026-11-30");
log("AF-10", v);
