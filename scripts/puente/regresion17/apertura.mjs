import { assert, co, event, ingest, lc, log, lp, mappings, out, plan, review, state } from "./lib.mjs";
const a = lc(`
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial) VALUES(n,o,'USD demo','BBVA','USD',100,'2026-10-01');
 SET LOCAL ROLE authenticated;
 SELECT id INTO x FROM registrar_anticipo_proveedor(s,100,'USD','2026-10-20',18.5,'Transferencia','AD-PRE',n,NULL,NULL,gen_random_uuid());
 RESET ROLE;
 ${out("advance", "lp_source(o,'advance',x::text,cut)")} ${out("id", "x")}
 SET LOCAL ROLE authenticated;
 SELECT id INTO y FROM aplicar_anticipo_a_factura(x,d,100,'2026-11-26',gen_random_uuid());
 RESET ROLE;
 ${out("apply", "lp_source(o,'advance_apply',y::text,cut)")} ${out("applyId", "y")}
 ${out("disponible", "(select saldo_disponible from anticipos_proveedor where id=x)")}
 ${out("releido", "lp_source(o,'advance',x::text,cut)")}`);
const { ctx, seed } = mappings([["role:advance_supplier", "120-71-004", "ACTIVO", "USD"], [
  "role:opening",
  "301-71-004",
  "CAPITAL",
]]);
const first = event("advance", a.id, a.advance), next = event("advance_apply", a.applyId, a.apply);
const live = lp(ingest(first) + out("p", "(SELECT data FROM lc_proposals WHERE id=ev)") + state("status"), seed);
assert.equal(live.p.opening, true);
const opening = plan({ ...first, data: live.p }, ctx, live.p.cutoff, {
  openingVerified: true,
  openingAmount: 100,
});
const applied = plan(next, ctx);
const values = lp(
  `${ingest(first)} ${review(first, opening)} ${out("estadoA", "(ack->>'status')")}
 ${ingest(next)} ${review(next, applied)} ${out("estadoB", "(ack->>'status')")}
 ${
    out(
      "saldo",
      "(SELECT jsonb_build_object('MXN',sum(cargo-abono),'USD',sum(coalesce(cargo_me,0)-coalesce(abono_me,0)),'divisas',count(f.currency)) FROM poliza_movements m LEFT JOIN lc_foreign_currency f ON f.movement_id=m.id WHERE m.account_id='cross_120-71-004')",
    )
  }`,
  seed,
);
log("APERTURA-USD", {
  lcInicio: a.advance.openAmount,
  lcFin: a.disponible,
  lpApertura: opening.movements[0],
  lp: values,
});
assert.equal(values.estadoA, "approved");
assert.equal(values.estadoB, "approved");
assert.equal(a.disponible, 0);
assert.deepEqual(values.saldo, { MXN: 0, USD: 0, divisas: 2 });
for (
  const change of [
    "UPDATE accounts SET initial_balance=1850 WHERE id='cross_120-71-004';",
    "UPDATE lc_mappings SET account_id='cross_301-71-004' WHERE company_id=c AND key='role:advance_supplier';",
  ]
) {
  const stale = lp(
    ingest(first) + out("vista", "(SELECT data->'existingBalance' FROM lc_proposals WHERE id=ev)") +
      "SET LOCAL ROLE authenticated;" + change + "RESET ROLE; BEGIN " + review(first, opening) +
      "RAISE EXCEPTION 'Se aprobó una vista vencida'; EXCEPTION WHEN OTHERS THEN IF SQLERRM<>'LC_OPENING_CHANGED' THEN RAISE; END IF; END;" +
      state("actual"),
    seed,
  );
  assert.equal(stale.vista, 0);
  assert.equal(stale.actual.status, "pending");
  log("A05/A06", stale);
}
