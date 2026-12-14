import {
  assert,
  co,
  event,
  id,
  ingest,
  log,
  lp,
  mappings,
  out,
  plan,
  review,
  state,
} from "../regresion17/lib.mjs";
const party = id();
for (const direct of [true, false]) {
  const { ctx, seed: orig } = mappings([["role:receivable", "105-88-701", "ACTIVO"], [
    "role:opening",
    "301-88-701",
    "CAPITAL",
  ]]);
  const seed = orig +
    `INSERT INTO third_parties(id,company_id,rfc,nombre,rol,cuenta_operacion_code,cuenta_contrapartida_code) VALUES('cliente-demo','${co}','BBB010101BBB','Cliente demo','CLIENTE','401.01','105.01');` +
    (direct
      ? `INSERT INTO lc_mappings(company_id,key,account_id) VALUES('${co}','party:customer:${party}','pc_cta_cxc') ON CONFLICT (company_id,key) DO UPDATE SET account_id=excluded.account_id;`
      : "");
  if (direct) ctx.mappings.push({ company_id: co, key: "party:customer:" + party, account_id: "pc_cta_cxc" });
  ctx.parties.push({
    companyId: co,
    id: "cliente-demo",
    rfc: "BBB010101BBB",
    rol: "CLIENTE",
    cuentaContrapartidaCode: "105.01",
  });
  const p = event("sale", id(), {
    date: "2026-10-01",
    rate: 1,
    amount: 120,
    currency: "MXN",
    openAmount: 120,
    thirdParty: party,
    rfc: "BBB010101BBB",
    reference: "CTE-AP",
    state: "active",
    method: "PPD",
    uuid: id().toUpperCase(),
  });
  if (!direct) {
    const foreign = { ...p, data: { ...p.data, rfc: "XEXX010101000" } };
    const multiple = lp(
      ingest(foreign) + state("decision"),
      seed + `INSERT INTO third_parties(id,company_id,rfc,nombre,rol,tipo_tercero_diot,cuenta_operacion_code,cuenta_contrapartida_code)
        VALUES ('cliente-foreign-a','${co}','XEXX010101000','Cliente A','CLIENTE','05','401.01','105.01'),
               ('cliente-foreign-b','${co}','XEXX010101000','Cliente B','CLIENTE','05','401.01','105.01');`,
    );
    assert.equal(multiple.decision.status, "blocked");
    assert.match(multiple.decision.reason, /auxiliar específico/);
  }
  const rx = lp(
    ingest(p) + out("data", "(SELECT data FROM lc_proposals WHERE id=ev)") + state("registro"),
    seed,
  );
  const pl = plan({ ...p, data: rx.data }, ctx, "2026-11-01", { openingVerified: true, openingAmount: 120 });
  const res = lp(
    ingest(p) + "BEGIN " + review(p, pl) + state("decision") + "EXCEPTION WHEN OTHERS THEN " +
      out("error", "SQLERRM") + " END;",
    seed,
  );
  assert.equal(res.decision?.status, "approved", res.error);
  assert.equal(rx.data.openingAccount, pl.movements[0].accountId);
  assert.equal(rx.data.openingAccount, "pc_cta_cxc");
  log("AF-09", {
    direct,
    estado: rx.registro,
    auxiliarReceptor: rx.data.openingAccount,
    auxiliarPlan: pl.movements[0].accountId,
    res,
  });
}
