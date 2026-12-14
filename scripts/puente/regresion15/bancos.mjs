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
INSERT INTO tipos_cambio_dof(fecha,usd_mxn,eur_mxn) VALUES('2026-10-31',18.50,20),('2026-11-30',19.50,21) ON CONFLICT(fecha) DO UPDATE SET usd_mxn=excluded.usd_mxn,eur_mxn=excluded.eur_mxn;
INSERT INTO cuentas_bancarias(id,organization_id,alias,banco,moneda,saldo_inicial,fecha_saldo_inicial)
VALUES(n,o,'USD auditoría','BBVA','USD',100,'2026-10-01');
${out("bank", "n")}${out("opening", "lp_source(o,'receipt','opening:'||n,cut)")}${
  out("nov01", "lp_balances(o,cut)->'banks'")
}${out("nov30", "lp_balances(o,lastday)->'banks'")}`);
const { ctx, seed } = mappings([["bank:" + a.bank, "102-89-045", "ACTIVO", "USD"], [
  "role:opening",
  "301-89-045",
  "CAPITAL",
]]);
const p = event("receipt", "opening:" + a.bank, a.opening);
const rx = lp(
  ingest(p) + out("data", "(SELECT data FROM lc_proposals WHERE id=ev)") + state("registro"),
  seed,
);
const pl = plan({ ...p, data: rx.data }, ctx, "2026-11-01", { openingVerified: true });
const res = lp(
  ingest(p) + review(p, pl) + out("status", "ack->>'status'") +
    out(
      "banco",
      "(select jsonb_build_object('cargo',m.cargo,'cargo_me',m.cargo_me,'tipo',m.tipo_cambio,'divisa',f.currency) from poliza_movements m left join lc_foreign_currency f on f.movement_id=m.id where m.poliza_id=ack->>'poliza_id' and m.account_id='cross_102-89-045')",
    ) + out("nov01", "lc_balances(c,'2026-11-01')->'banks'") +
    out("nov30", "lc_balances(c,period_end)->'banks'"),
  seed,
);
assert.equal(res.status, "approved");
assert.deepEqual(res.banco, { cargo: 1850, cargo_me: 100, tipo: 18.5, divisa: "USD" });
ctx.accounts.find((i) => i.id === "cross_102-89-045").currency = "MXN";
assert.throws(
  () => plan({ ...p, data: rx.data }, ctx, "2026-11-01", { openingVerified: true }),
  /no corresponde/,
);
const bad = lp(
  ingest(p) + "BEGIN " + review(p, pl) + ` EXCEPTION WHEN OTHERS THEN ${out("error", "SQLERRM")} END;` +
    state("noAprobada"),
  seed + "UPDATE accounts SET currency='MXN' WHERE id='cross_102-89-045';",
);
assert.equal(bad.error, "LC_BANK_CURRENCY");
log("AF-04", res.banco);
