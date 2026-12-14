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
x:=gen_random_uuid();
INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES(n,o,'Cuenta A','BBVA','MXN',100,'2026-10-01'),(x,o,'Cuenta B','BBVA','MXN',70,'2026-10-01');
${out("idA", "n")}${out("idB", "x")}${out("aperturaA", "lp_source(o,'receipt','opening:'||n,cut)")}${
  out("aperturaB", "lp_source(o,'receipt','opening:'||x,cut)")
}${out("total", "lp_balances(o,cut)->'banks'")}`);
const k = "bank:" + a.idB, main = "cross_102-89-010";
const { ctx, seed } = mappings([[k, "102-89-011", "ACTIVO"], ["bank:" + a.idA, "102-89-010", "ACTIVO"], [
  "role:opening",
  "301-89-010",
  "CAPITAL",
]]);
const conflict = lp(
  `BEGIN UPDATE lc_mappings SET account_id='${main}' WHERE company_id=c AND key='${k}'; EXCEPTION WHEN OTHERS THEN ${
    out("error", "SQLERRM")
  } END;`,
  seed,
);
assert.equal(conflict.error, "LC_BANK_SHARED");
const ps = [
  event("receipt", "opening:" + a.idA, a.aperturaA),
  event("receipt", "opening:" + a.idB, a.aperturaB),
];
for (const prior of [0, 40]) {
  const setup = seed + `UPDATE accounts SET initial_balance=${prior} WHERE id='${main}';`;
  const data = lp(
    ps.map((p, i) => ingest(p) + out("e" + i, "(SELECT data FROM lc_proposals WHERE id=ev)")).join(""),
    setup,
  );
  const pls = ps.map((p, i) =>
    plan({ ...p, data: data["e" + i] }, ctx, "2026-11-01", { openingVerified: true })
  );
  const res = lp(
    ps.map((p, i) => ingest(p) + review(p, pls[i]) + state("banco" + i)).join("") +
      out("total", "lc_balances(c,'2026-11-01')->'banks'"),
    setup,
  );
  assert.equal(res.total, a.total);
  assert.equal(res.total, 170);
  const reversed = lp(
    [1, 0].map((i) => ingest(ps[i]) + review(ps[i], pls[i])).join("") +
      out("total", "lc_balances(c,'2026-11-01')->'banks'"),
    setup,
  );
  assert.equal(reversed.total, res.total);
  log("AF-03", {
    prior,
    base: [data.e0.existingBalance, data.e1.existingBalance],
    cargos: pls.map((p) => p.movements[0].cargo),
    lc: a.total,
    lp: res,
  });
}
