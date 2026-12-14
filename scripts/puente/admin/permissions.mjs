import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { call, fixture, login } from "../local-fixtures.mjs";
import { forbidden, lp, ok } from "./fixtures.mjs";

export function checkMetadata(value) {
  const serialized = JSON.stringify(value);
  assert.ok(!/"(?:token|token_hash|credential|payload|xml|pdf|source|data|document|amount|poliza_id|user_id|email)"\s*:/i.test(serialized));
  assert.ok(!/REFERENCIA-PRIVADA|@puente\.example\.test/.test(serialized));
}

export const decision = (p_company, p_event, p_action) => ({
  p_company, p_event, p_action, p_reason: "Falta el estado de cuenta", p_poliza: null, p_movements: null, p_cfdi: null,
});

export async function permissions(t) {
  const { company, org, rpc, panel, edge, customer, enqueue, detail, jwt, slug } = t;
  assert.equal(ok(await rpc("owner", "lc_set_enabled", { p_company: company, p_enabled: true })), true);
  const code = ok(await rpc("associate", "lc_issue_code", { p_company: company }));
  const credentials = { code, cutoff: "2026-11-01" };
  assert.equal((await edge("supervisor", "connect", { org, ...credentials })).status, 403);
  assert.equal(ok(await customer("connect", credentials)).company, company);
  assert.equal(ok(await customer("resume")).state, "active");
  const event = enqueue();
  assert.equal(ok(await customer("sync")).delivered, 1);
  assert.equal(lp(`SELECT status FROM lc_proposals WHERE id='${event}'`), "pending");
  t.received = event;
  // La identidad global coincide con un administrador de esta organización y un socio del despacho.
  for (const action of ["status", "catalogs", "detail", "sync", "retry", "revoke", "pause", "resume", "seed", "reconciliation"]) {
    assert.equal((await edge("supervisor", action, { org, id: event })).status, 403, action);
  }
  for (const role of ["administrator", "ledger"]) {
    assert.equal((await edge(role, "adminList")).status, 403);
    assert.equal((await edge(role, "adminSuspend", { org })).status, 403);
    assert.equal((await edge(role, "status", { org: fixture.org })).status, 403);
  }
  assert.equal(ok(await edge("ledger", "status", { org })).canManage, false);
  assert.equal((await edge("ledger", "revoke", { org })).status, 403);

  const technical = { p_company: company, p_action: "suspend", p_revision: (await detail("lp")).revision,
    p_request: randomUUID(), p_reason: "Mantenimiento técnico" };
  for (const role of ["owner", "associate", "accountant", "support", "billing"]) {
    forbidden(await rpc(role, "lc_admin_panel", {}));
    forbidden(await rpc(role, "lc_admin_action", technical));
  }
  for (const [fn, args] of [
    ["lc_issue_code", {}], ["lc_revoke", {}], ["lc_set_enabled", { p_enabled: false }],
    ["lc_review_context", { p_event: event }],
    ["lc_change_concept", { p_poliza: "externa", p_previous: "uno", p_concept: "dos" }],
    ...["reject", "approve"].map((action) => ["lc_review", decision(company, event, action)]),
  ]) forbidden(await rpc("operator", fn, { p_company: company, ...args }));
  const mapping = { company_id: company, key: "role:advance", account_id: "adm_" + slug };
  const save = (role) => call("lp", "/rest/v1/lc_mappings", { method: "POST", body: mapping, token: jwt[role] });
  assert.equal((await save("operator")).status, 403);
  ok(await save("accountant"));
  const outside = (await login("lp", "lp-owner-b")).access_token;
  for (const table of ["lc_links", "lc_proposals", "lc_mappings"]) {
    const path = "/rest/v1/" + table + "?select=company_id&company_id=eq." + company;
    for (const token of [jwt.operator, jwt.support, jwt.billing, outside]) {
      assert.equal(ok(await call("lp", path, { token })).length, 0);
    }
    assert.equal(ok(await call("lp", path, { token: jwt.accountant })).length, 1);
  }
  const list = ok(await edge("supervisor", "adminList", { search: slug }));
  const catalog = ok(await panel({ p_query: slug }));
  assert.equal(list.total, 1);
  assert.equal(list.rows[0].org, org);
  assert.equal(catalog.total, 1);
  assert.equal(catalog.items[0].companyId, company);
  checkMetadata([list, catalog, ok(await edge("supervisor", "adminDetail", { org }))]);
  assert.equal(ok(await edge("supervisor", "adminList", { search: slug, page: 1 })).rows.length, 0);
  assert.equal(ok(await panel({ p_query: slug, p_page: 2 })).items.length, 0);
}
