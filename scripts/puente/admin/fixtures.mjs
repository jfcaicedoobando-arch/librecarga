import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { address, call, email, login, user } from "../local-fixtures.mjs";
import { assertLocalDocker, root, sql } from "../local-docker.mjs";

export const lc = (query) => sql("lc", query);
export const lp = (query) => sql("lp", query);
export function ok(response, operation = "operación") {
  // Evitar que el error de una aserción publique credenciales o documentos.
  assert.ok(response.status >= 200 && response.status < 300, operation + " HTTP " + response.status);
  return response.data;
}
export function forbidden(response) {
  assert.ok(response.status >= 400 && response.status < 500);
  assert.equal(response.data.message, "LC_FORBIDDEN");
}
const roles = {
  lc: { administrator: "admin_org", supervisor: "super_admin", ledger: "contador" },
  lp: { owner: "NONE", accountant: "NONE", associate: "NONE", operator: "SUPERADMIN",
    support: "SUPPORT_READONLY", billing: "BILLING_OPS" },
};
export async function createScenario() {
  assertLocalDocker();
  execFileSync(process.execPath, [join(root, "scripts/puente/local-check.mjs")], { windowsHide: true });
  for (const key of ["lc", "lp"]) {
    assert.equal(await (await fetch(address(key) + "/health", { redirect: "error" })).text(), "puente-local-" + key);
  }
  const org = randomUUID(), slug = org.slice(0, 8), company = "pc_adm_" + slug, ws = "ws_" + slug;
  const name = "Administración " + slug, rfc = "ADM010101AA1";
  const ident = {}, actor = {}, jwt = {};
  for (const key of ["lc", "lp"]) {
    for (const role of Object.keys(roles[key])) {
      actor[role] = "adm-" + role + "-" + slug;
      ident[role] = await user(key, actor[role]);
      jwt[role] = (await login(key, actor[role])).access_token;
    }
  }
  const lcRoles = Object.entries(roles.lc);
  lc(`BEGIN;
    INSERT INTO organizations(id,nombre,rfc,onboarding_completado) VALUES ('${org}','${name}','${rfc}',true);
    INSERT INTO configuracion(organization_id,categoria,clave,valor) VALUES('${org}','empresa','rfc',to_jsonb('${rfc}'::text))
      ON CONFLICT (organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor;
    INSERT INTO user_roles(user_id,role) VALUES
      ${lcRoles.map(([key, role]) => `('${ident[key]}','${role}')`).join(",")}
      ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
    INSERT INTO organization_members(organization_id,user_id,role) VALUES
      ${lcRoles.map(([key, role]) => `('${org}','${ident[key]}','${role === "super_admin" ? "admin_org" : role}')`).join(",")};
    INSERT INTO super_admin_org_activa(user_id,organization_id) VALUES('${ident.supervisor}','${org}');
    COMMIT;`);
  const members = [["associate", "SOCIO"], ["accountant", "CONTADOR"], ["operator", "SOCIO"]];
  lp(`BEGIN;
    INSERT INTO organizations(id,name,owner_user_id) VALUES('${ws}','Despacho ${slug}','${ident.owner}');
    INSERT INTO companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal)
      VALUES('${company}','${ident.owner}','${ws}','${name}','${rfc}','601','64000');
    -- Sólo el alta inicial de perfiles sintéticos usa el rol de aprovisionamiento.
    SET LOCAL request.jwt.claims='{"role":"service_role"}';
    INSERT INTO user_profiles(id,email,platform_role,status) VALUES
      ${Object.entries(roles.lp).map(([key, role]) => `('${ident[key]}','${email(actor[key])}','${role}','ACTIVO')`).join(",")}
      ON CONFLICT(id) DO UPDATE SET platform_role=EXCLUDED.platform_role,status='ACTIVO';
    SET LOCAL request.jwt.claims='{}';
    INSERT INTO workspace_members(id,workspace_id,user_id,email,role,status,invited_by) VALUES
      ${members.map(([key, role]) =>
        `('m_${key}_${slug}','${ws}','${ident[key]}','${email(actor[key])}','${role}','ACTIVO','${ident.owner}')`).join(",")};
    INSERT INTO company_member_access(id,company_id,member_id,user_id,role_override) VALUES
      ${members.map(([key, role]) => `('a_${key}_${slug}','${company}','m_${key}_${slug}','${ident[key]}','${role}')`).join(",")};
    INSERT INTO accounts(id,company_id,code,name,type,nature,level,is_affectable,sat_group_code)
      VALUES('adm_${slug}','${company}','106.01','Anticipos','ACTIVO','DEUDORA',2,true,'106.01');
    COMMIT;`);
  const post = (key, route, role, body) => {
    assert.ok(jwt[role]);
    return call(key, route, { token: jwt[role], method: "POST", body });
  };
  const edge = (role, action, data = {}) => post("lc", "/functions/v1/librepaq-sync", role, { action, ...data });
  const customer = (action, data) => edge("administrator", action, { org, ...data });
  const rpc = (role, routine, data) => post("lp", "/rest/v1/rpc/" + routine, role, data);
  const panel = (data = {}) => rpc("operator", "lc_admin_panel", { p_company: company, ...data });
  const detail = async (key) => key === "lc"
    ? ok(await edge("supervisor", "adminDetail", { org }), "Detalle LC").item
    : ok(await panel(), "Detalle LP").detail;
  const action = async (key, command, revision, request = randomUUID(), reason = "Mantenimiento de prueba") => {
    revision ??= (await detail(key)).revision;
    return key === "lc"
      ? edge("supervisor", "admin" + command[0].toUpperCase() + command.slice(1), { org, revision, requestId: request, reason })
      : rpc("operator", "lc_admin_action", { p_company: company, p_revision: revision, p_action: command, p_request: request, p_reason: reason });
  };
  const enqueue = () => {
    const id = randomUUID();
    lc(`INSERT INTO lp_outbox(id,org,kind,source,payload) VALUES ('${id}','${org}','advance','${randomUUID()}',
      '{"date":"2026-11-24","amount":80,"currency":"MXN","rate":1,"reference":"REFERENCIA-PRIVADA","bankId":"pc-bank","state":"active"}');`);
    return id;
  };
  return { org, company, name, rfc, actor, jwt, ident, slug, edge, customer, rpc, panel, detail, action, enqueue };
}
