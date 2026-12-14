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
const a = lc(`
SET LOCAL ROLE authenticated;
SELECT id INTO x FROM registrar_anticipo_proveedor(s,10,'MXN','2026-11-20',1,'Transferencia','REACT',b,NULL,NULL,gen_random_uuid());
RESET ROLE;
${out("id", "x")} ${out("original", "lp_source(o,'advance',x::text,cut)")}
UPDATE lp_outbox SET status='pending',payload=lp_source(o,'advance',x::text,cut) WHERE org=o AND kind='advance' AND source=x::text;
UPDATE lp_connections SET state='revoked',credential=NULL WHERE org=o;
SET LOCAL ROLE authenticated;
PERFORM cancelar_anticipo_proveedor(x,'Cancelación durante la pausa definitiva en demo');
RESET ROLE;
UPDATE lp_connections SET state='connecting',credential='solo-simulacion' WHERE org=o;
UPDATE lp_connections SET state='paused' WHERE org=o;
UPDATE lp_connections SET state='active' WHERE org=o;
${out("cancelacion", "lp_source(o,'advance',x::text,cut)")}
${out("saldoActual", "lp_balances(o,current_date)->'banks'")}
${out("cola", "(SELECT count(*) FROM lp_claim(o) where kind='advance' and source=x::text)")}
${
  out(
    "reportados",
    "(SELECT jsonb_agg(status) FROM lp_outbox WHERE org=o AND kind='advance' AND source=x::text)",
  )
}
UPDATE lp_connections SET state='paused' WHERE org=o;
PERFORM lp_seed(o,cut);
${
  out(
    "colaConHistoricos",
    "(SELECT count(*) FROM lp_outbox WHERE org=o AND kind='advance' AND source=x::text AND status='queued')",
  )
}`);
const { ctx, seed } = mappings([["role:advance_supplier", "120-90-555", "ACTIVO"]]);
const p = event("advance", a.id, a.original),
  q = event("advance", a.id, a.cancelacion, 2),
  first = plan(p, ctx);
const v = lp(
  ingest(p) +
    "PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',(SELECT user_id FROM companies WHERE id=c))::text,true); PERFORM lc_revoke(c); PERFORM lc_connect(lc_issue_code(c),l.org_id,l.rfc,l.cutoff,encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex')); SELECT * INTO l FROM lc_links WHERE company_id=c;" +
    state("antes") + "BEGIN " + review(p, first) +
    ` EXCEPTION WHEN OTHERS THEN ${out("denegada", "SQLERRM")} END;` +
    out("saldoActual", "lc_balances(c,current_date)->'banks'") + ingest(q) + state("baja"),
  seed,
);
assert.equal(a.cola, 1);
assert.equal(v.antes.status, "superseded");
assert.equal(v.denegada, "LC_OUTDATED");
assert.equal(v.saldoActual, a.saldoActual);
assert.equal(v.baja.status, "blocked");
log("AF-06", v);
