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
 INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial) VALUES(n,o,'USD demo','BBVA','USD',100,'2026-10-01');
 SET LOCAL ROLE authenticated;
 SELECT id INTO x FROM registrar_anticipo_proveedor(s,100,'USD','2026-11-20',18.5,'Transferencia','AD-PRE',n,NULL,NULL,gen_random_uuid());
 RESET ROLE;
 ${out("bank", "n")} ${out("advance", "lp_source(o,'advance',x::text,cut)")} ${out("id", "x")}
 SET LOCAL ROLE authenticated;
 SELECT id INTO y FROM aplicar_anticipo_a_factura(x,d,100,'2026-11-26',gen_random_uuid());
 RESET ROLE;
 ${out("apply", "lp_source(o,'advance_apply',y::text,cut)")} ${out("applyId", "y")}
 ${out("disponible", "(select saldo_disponible from anticipos_proveedor where id=x)")}
 ${out("releido", "lp_source(o,'advance',x::text,cut)")}`);
const { ctx, seed } = mappings([["bank:" + a.bank, "102-71-004", "ACTIVO", "USD"], [
  "role:advance_supplier",
  "120-71-004",
  "ACTIVO",
  "USD",
], [
  "role:opening",
  "301-71-004",
  "CAPITAL",
]]);
const first = event("advance", a.id, a.advance), next = event("advance_apply", a.applyId, a.apply);

const applied = plan(next, ctx);
for (const allowed of [true, false]) {
  const r = lp(
    ingest(first) + (allowed
      ? review(first, plan(first, ctx))
      : "PERFORM lc_review(c,ev,'reject','No coincide',null,'[]');") +
      state("alta") + ingest(next) + "BEGIN " + review(next, applied) +
      ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` + state("aplicacion") +
      out(
        "anticipo",
        "(SELECT jsonb_build_object('MXN',sum(cargo-abono),'USD',sum(coalesce(cargo_me,0)-coalesce(abono_me,0))) FROM poliza_movements m WHERE m.account_id='cross_120-71-004')",
      ),
    seed,
  );
  if (allowed) {
    assert.deepEqual(r.anticipo, { USD: 0, MXN: 0 });
  } else {
    assert.equal(r.error, "LC_ADVANCE_PENDING");
    assert.equal(r.aplicacion.status, "pending");
  }
  log(allowed ? "control" : "rechazo", { disponible: a.disponible, lp: r });
}
const pending = lp(
  ingest(first) + ingest(next) + "BEGIN " + review(next, applied) +
    ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` + state("stillWaiting"),
  seed,
);
assert.equal(pending.error, "LC_ADVANCE_PENDING");
assert.equal(pending.stillWaiting.status, "pending");

const before = event("advance", a.id, { ...a.advance, date: "2026-10-20", openAmount: 100 });
const opening = lp(ingest(before) + out("data", "(select data from lc_proposals where id=ev)"), seed);
assert.equal(opening.data.opening, true);
const initial = plan({ ...before, data: opening.data }, ctx, "2026-11-01", {
  openingVerified: true,
  openingAmount: 100,
});
const verified = lp(
  ingest(before) + review(before, initial) + state("apertura") + ingest(next) + review(next, applied) +
    state("aplicacion") + out(
      "remaining",
      "(select sum(cargo_me - abono_me) from poliza_movements where account_id='cross_120-71-004')",
    ),
  seed,
);
assert.equal(verified.apertura.status, "approved");
assert.equal(verified.aplicacion.status, "approved");
assert.equal(verified.remaining, 0);
const third = event("advance_apply", id(), a.apply);
const double = lp(
  ingest(first) + review(first, plan(first, ctx)) + ingest(next) + review(next, applied) + ingest(third) +
    "BEGIN " + review(third, plan(third, ctx)) +
    ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` + state("duplicada"),
  seed,
);
assert.equal(double.error, "LC_ADVANCE_BALANCE");
console.log("AF-01");
