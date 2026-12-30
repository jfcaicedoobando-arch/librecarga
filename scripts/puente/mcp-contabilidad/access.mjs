import assert from "node:assert/strict";
import { call, login } from "../local-fixtures.mjs";
import { added, baseline, period } from "./client.mjs";
import { test, denied, P, D, T, L, H, Q, FILE, M0 } from "./scenario.mjs";
import { A, B, uid } from "./fixtures.mjs";
import { twin, C } from "./state.mjs";
import { draft, rebuilt } from "./rebuild.mjs";

export const prepareNames = [
  "autorizar_reps_librecarga",
  "preparar_xml_librecarga",
  "preparar_cuenta",
  "preparar_poliza_manual",
  "preparar_incorporacion",
  "preparar_reclasificacion",
  "preparar_poliza",
  "preparar_cruce_reconstruido",
].map((n) => "lp_" + n);
export function catalog(client, write, oauth = false, disabled = false) {
  const names = [
    ...baseline,
    ...(disabled ? [] : added),
    ...(write ? prepareNames : []),
    ...(oauth ? ["lp_perfil"] : []),
  ];
  assert.deepEqual(client.tools.map((t) => t.name).sort(), names.sort());
  for (const tool of client.tools) {
    assert.equal(tool.annotations.readOnlyHint, !prepareNames.includes(tool.name));
    assert.equal(tool.annotations.destructiveHint, false);
    if (oauth && added.includes(tool.name)) assert.deepEqual(tool.securitySchemes[0].scopes, ["lp.read"]);
  }
}
async function refuse(client) {
  await denied(
    client.raw("lp_preparar_cuenta", {
      requestId: uid(6001),
      parentCode: "601",
      code: "601-12",
      name: "No crear",
      satGroupCode: "601.01",
    }),
    -32602,
  );
}
async function checkReads(c) {
  let cut;
  for (const name of added) {
    const extra = name === L ? { accountId: "cash" } : name === Q ? { dataVersion: cut } : {};
    const res = await c.read(name, { ...period, ...extra });
    assert.equal(res.scope.company, A);
    assert.equal(res.scope.simulation, false);
    assert.ok(res.dataVersion);
    if (name === H) cut = res.dataVersion;
  }
}
test("A01", async (t) => {
  t.seed();
  const p = await t.access("prepare");
  catalog(t.client, false);
  catalog(p, true);
  await refuse(t.client);
  await checkReads(t.client);
  await checkReads(p);
});
test("A02", async (t) => {
  t.seed();
  for (const write of [false, true]) {
    const token = await t.app.token(t.g.oauth.id, write);
    const c = await t.access(write ? "oauth-prepare" : "oauth-read", token);
    catalog(c, write, true);
    assert.equal((await c.read("lp_perfil", {})).id, t.g.oauth.id);
    await checkReads(c);
    if (!write) await refuse(c);
  }
});
async function unavailable(t, url, role, name) {
  await t.view(
    url,
    name,
    async (page) => {
      await page
        .getByText(
          /Explorar Empresa Ejemplo|otra empresa|fuera de|no tienes|sin acceso|elige una empresa|no (se |está |hay )|empresa distinta|cambia de empresa|no corresponde|selecciona una empresa|no disponible/i,
        )
        .first()
        .waitFor();
      const text = await page.locator("body").innerText();
      assert.doesNotMatch(text, /Flete de noviembre|3,480\.00|Venta a crédito/);
    },
    role,
    390,
  );
}
test("A03", async (t) => {
  t.seed();
  const operator = await t.access("operator");
  const first = await operator.read(P, { ...period, limit: 1 });
  assert.ok(first.nextCursor);
  t.modify("UPDATE workspace_members SET status='REVOCADO' WHERE id='pc_m_contador'", "Baja del operador");
  await denied(operator.raw(P, { ...period, limit: 1, cursor: first.nextCursor }), 401);
  await unavailable(t, first.rows[0].url, "lp-contador", "revocado");
  t.report.revocation = { continuationDenied: true, previousLinkDenied: true };
});
test("A04", async (t) => {
  t.seed();
  const first = await t.read(P, { limit: 1 });
  t.modify(
    `UPDATE erp27_mcp_keys SET expires_at=now()-interval '1 second' WHERE id='${t.g.primary.id}'`,
    "Caducidad",
  );
  await denied(t.client.raw(FILE, { journalId: first.rows[0].journalId }), 401);
  const renewed = await t.access("next");
  await denied(renewed.raw(P, { ...period, limit: 1, cursor: first.nextCursor }), "MCP_CURSOR");
  const next = await renewed.read(P, { ...period, limit: 1 });
  assert.equal(next.rows[0].journalId, first.rows[0].journalId);
  assert.equal((await renewed.read(FILE, { journalId: next.rows[0].journalId })).company, A);
});
test("A05", async (t) => {
  t.seed(M0() + twin());
  const tenant = await t.access("tenant");
  const query = { ...period, type: "EGRESO", folio: 1 };
  const [a, b] = await Promise.all([t.client.read(P, query), tenant.read(P, query)]);
  assert.deepEqual([a.scope.company, a.rows[0].journalId, a.rows[0].debit], [A, "G1", "3480.00"]);
  assert.deepEqual([b.scope.company, b.rows[0].journalId, b.rows[0].debit], [B, "B1", "987.65"]);
  assert.equal((await tenant.read(D, { ...period, folio: "F001" })).rows[0].uuid, uid(55));
  assert.equal((await t.read(D, { folio: "F001" })).rows[0].uuid, uid(3));
  await denied(tenant.raw(T, { ...period, accountId: "cash" }), "MCP_ACCOUNT");
  await unavailable(t, a.rows[0].url, "lp-owner-b", "empresa-ajena");
});
test("A06", async (t) => {
  t.seed();
  const auth = await login("lp", "lp-owner-c");
  const req = await call("lp", "/rest/v1/rpc/erp27_mcp_connections", {
    token: auth.access_token,
    method: "POST",
    body: { p_action: "issue", p_company: C, p_id: null, p_scope: "read", p_name: "Sin vínculo" },
  });
  assert.match(String(req.data?.message), /MCP_ACCESS/);
  assert.equal(t.db(`select count(*) from erp27_mcp_keys where company_id='${C}'`), "0");
  await t.view(
    "/cuentas",
    "independiente",
    async (page) => {
      await page
        .getByText(/Independiente C/)
        .first()
        .waitFor();
      assert.doesNotMatch(await page.locator("body").innerText(), /Empresa MCP A/);
    },
    "lp-owner-c",
  );
  assert.equal((await t.read(T)).scope.company, A);
});
test("A07", async (t) => {
  t.seed(M0() + rebuilt(t.g.owner));
  assert.equal((await t.read(T, draft)).scope.id, draft.bookId);
  t.modify(
    `DELETE FROM rebuild_access WHERE company_id='${A}' AND actor='${t.g.owner}'`,
    "Retiro de acceso al borrador",
  );
  await t.fail(T, draft, "MCP_ACCESS");
  assert.equal((await t.read(T)).scope.kind, "traditional");
});
test("A08", async (t) => {
  t.seed();
  const res = await t.client.read("lp_estado_recepcion", { year: 2026, month: 11 });
  assert.equal(res.sourcePaused, true);
  for (const flag of ["source_suspended", "receive_suspended"]) {
    t.modify(`UPDATE lc_links SET ${flag}=true WHERE company_id='${A}'`, "Suspensión " + flag);
    await t.fail(T, {}, 401);
    await denied(t.client.raw("lp_estado_recepcion", { year: 2026, month: 11 }), 401);
    t.modify(`UPDATE lc_links SET ${flag}=false WHERE company_id='${A}'`, "Fin de la suspensión local");
    assert.equal((await t.read(T)).scope.company, A);
  }
});
