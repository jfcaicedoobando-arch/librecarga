import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { checkNetwork } from "./browser/apps.mjs";
import { address, call, fixture, login, user } from "./local-fixtures.mjs";

import { sql } from "./local-docker.mjs";

export async function reviewPair(prefix) {
  assert.ok(["hist_", "review_", "support_", "year_", "batch_"].includes(prefix));
  checkNetwork();
  const { rfc } = fixture;
  const org = randomUUID(),
    company = prefix + org.slice(0, 12);
  const workspace = "ws_" + org.slice(0, 12);
  const cutoff = "2026-01-01";
  for (const key of ["lc", "lp"]) {
    assert.equal(
      await (
        await fetch(address(key) + "/health", { redirect: "error" })
      ).text(),
      "puente-local-" + key,
    );
    assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
  }
  const [adminId, ownerId] = await Promise.all([
    user("lc", "lc-" + company),
    user("lp", "lp-" + company),
  ]);
  const [admin, owner] = await Promise.all([
    login("lc", "lc-" + company),
    login("lp", "lp-" + company),
  ]);
  const edge = (action, props = {}) =>
    call("lc", "/functions/v1/librepaq-sync", {
      method: "POST",
      token: admin.access_token,
      body: { action, org, ...props },
    });
  const check = async (action, props = {}) => {
    const r = await edge(action, props);
    assert.equal(r.status, 200, action + " " + (r.data?.message ?? r.status));
    return r.data;
  };
  const rpc = async (name, props = {}) => {
    const r = await call("lp", "/rest/v1/rpc/" + name, {
      method: "POST",
      token: owner.access_token,
      body: { p_company: company, ...props },
    });
    assert.equal(r.status, 200, name + " " + r.status);
    return r.data;
  };
  const count = () =>
    Number(
      sql(
        "lp",
        "SELECT count(*) FROM lc_proposals WHERE company_id='" + company + "'",
      ),
    );
  sql(
    "lc",
    `BEGIN;
    INSERT INTO organizations(id,nombre,rfc,onboarding_completado) VALUES('${org}','Histórico local','${rfc}',true);
    INSERT INTO organization_members(organization_id,user_id,role) VALUES('${org}','${adminId}','admin_org');
    INSERT INTO user_roles(user_id,role) VALUES('${adminId}','admin_org') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
    INSERT INTO configuracion(organization_id,categoria,clave,valor)
      VALUES('${org}','empresa','rfc',to_jsonb('${rfc}'::text)) ON CONFLICT(organization_id,categoria,clave)
      DO UPDATE SET valor=EXCLUDED.valor;
  COMMIT;`,
  );
  sql(
    "lp",
    `BEGIN;
    INSERT INTO organizations(id,name,owner_user_id) VALUES('${workspace}','Histórico local','${ownerId}');
    INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal,current_year)
      VALUES('${company}','${ownerId}','${workspace}','Histórico local','${rfc}','601','64000',2026);
  COMMIT;`,
  );
  assert.equal(count(), 0);
  await rpc("lc_set_enabled", { p_enabled: true });
  return { check, count, rpc, edge, company, org, cutoff, adminId, rfc };
}

// Verificar los acuses en la organización de origen, incluso al repetir el sondeo.
export async function checkBatchAcknowledgements(company) {
  checkNetwork();
  assert.match(company, /^batch_[0-9a-f]{8}-[0-9a-f]{3}$/);
  const org = sql("lc", `SELECT org FROM lp_connections WHERE company='${company}' AND state='paused'`);
  assert.match(org, /^[0-9a-f-]{36}$/);
  const admin = await login("lc", "lc-" + company);
  const run = async (action) => {
    const r = await call("lc", "/functions/v1/librepaq-sync", {
      method: "POST", token: admin.access_token, body: { action, org },
    });
    assert.equal(r.status, 200, action + " " + (r.data?.message ?? r.status));
    if (action === "sync") assert.equal(r.data.failed, 0);
  };
  const dest = () => sql("lp", `SELECT id,status,poliza_id FROM lc_proposals
    WHERE company_id='${company}' ORDER BY id`);
  const expected = dest();
  assert.ok(expected.includes("|approved|"));
  await run("resume");
  try {
    for (let i = 0; i < 2; i++) {
      await run("sync");
      assert.equal(sql("lc", `SELECT id,status,poliza_id FROM lp_outbox
        WHERE org='${org}' ORDER BY id`), expected);
      assert.equal(dest(), expected);
    }
  } finally {
    await run("pause");
  }
  console.log("Acuses y pólizas coinciden en ambos ERP después de dos sincronizaciones.");
}
