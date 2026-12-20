import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";
import { sql } from "./local-docker.mjs";
import { jwt, password, projects } from "./local-config.mjs";

export const fixture = {
  org: "83380000-0000-4000-8000-000000000001", otherOrg: "83380000-0000-4000-8000-000000000002",
  company: "pc_empresa_a", otherCompany: "pc_empresa_b", rfc: "PCO010101AA1",
};
export const address = (key) => "http://127.0.0.1:" + projects[key].gateway;
export const email = (role) => role + "@puente.example.test";
export async function call(key, route, { method = "GET", body, token = jwt("anon"), headers = {} } = {}) {
  const result = await fetch(address(key) + route, {
    // En Bun, una pausa de Chromium puede dejar abierto el extremo local de un
    // socket ya cerrado en Docker. Usa conexiones nuevas sin repetir peticiones.
    ...(process.versions.bun ? { keepalive: false } : {}),
    method, headers: { apikey:jwt("anon"), Authorization:"Bearer " + token, "Content-Type":"application/json", ...headers },
    body:body === undefined ? undefined : JSON.stringify(body), signal:AbortSignal.timeout(45000),
  });
  const text = await result.text();
  let data; try {data=JSON.parse(text);} catch {data=text;}
  return { status:result.status, data };
}
export async function login(key, role) {
  const creds = { email:email(role), password };
  const result = await call(key,"/auth/v1/token?grant_type=password",{method:"POST",body:creds});
  assert.equal(result.status,200,role+" login: "+(result.data?.message ?? result.status));
  return result.data;
}
export async function user(key, role) {
  const create = await call(key, "/auth/v1/admin/users", {
    method:"POST",token:jwt("service_role"),body:{email:email(role),password,email_confirm:true,role:"authenticated"},
  });
  assert.ok([200,201,422].includes(create.status), "GoTrue admin " + role + ": " + (create.data?.message ?? create.status));
  const auth = await login(key,role);
  assert.match(auth.user.id,/^[0-9a-f-]{36}$/);
  if (auth.user.role !== "authenticated") {
    const fixed = await call(key, "/auth/v1/admin/users/" + auth.user.id, {
      method:"PUT", token:jwt("service_role"), body:{role:"authenticated"},
    });
    assert.equal(fixed.status,200,"Grupo Auth del fixture " + role);
  }
  return auth.user.id;
}
function quoted(raw) {return "'" + raw.replaceAll("'","''") + "'";}
export async function createFixtures(key) {
  if (key === "lc") {
    const [admin, other] = await Promise.all([user("lc","lc-admin"),user("lc","lc-admin-b")]);
    for (const [org,id,label] of [[fixture.org,admin,"A"],[fixture.otherOrg,other,"B"]]) {
      sql("lc", "BEGIN; INSERT INTO public.organizations(id,nombre,rfc) VALUES("+quoted(org)+",'Puente Aislado " + label + "',"+quoted(fixture.rfc)+") ON CONFLICT(id) DO NOTHING;" +
        "INSERT INTO public.organization_members(organization_id,user_id,role) VALUES("+quoted(org)+","+quoted(id)+",'admin_org') ON CONFLICT (organization_id,user_id) DO UPDATE SET role=EXCLUDED.role;" +
        "INSERT INTO public.user_roles(user_id,role) VALUES("+quoted(id)+",'admin_org') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;" +
        "INSERT INTO public.configuracion(organization_id,categoria,clave,valor) VALUES("+quoted(org)+",'empresa','rfc',to_jsonb("+quoted(fixture.rfc)+"::text)) ON CONFLICT(organization_id,categoria,clave) DO UPDATE SET valor=EXCLUDED.valor; COMMIT;");
    }
  } else {
    const [owner,contador,other] = await Promise.all(["lp-owner","lp-contador","lp-owner-b"].map(r=>user("lp",r)));
    for (const [company,id] of [[fixture.company,owner],[fixture.otherCompany,other]]) {
      const workspace = "ws_" + id.slice(0,8);
      sql("lp","BEGIN; INSERT INTO public.organizations (id,name,owner_user_id) VALUES("+quoted(workspace)+",'Despacho Prueba',"+quoted(id)+") ON CONFLICT(id) DO NOTHING;" +
        "INSERT INTO public.companies(id,user_id,organization_id,name,rfc,regimen_fiscal,codigo_postal) VALUES("+
        [company,id,workspace,"Empresa "+company,fixture.rfc,"601","64000"].map(quoted).join(",")+") ON CONFLICT(id) DO NOTHING; COMMIT;");
    }
    sql("lp","BEGIN; INSERT INTO public.workspace_members(id,workspace_id,user_id,email,role,status,invited_by) VALUES("+
      ["pc_m_contador","ws_"+owner.slice(0,8),contador,email("lp-contador"),"CONTADOR","ACTIVO",owner].map(quoted).join(",")+") ON CONFLICT(id) DO NOTHING;"+
      "INSERT INTO public.company_member_access(id,company_id,member_id,user_id,role_override) VALUES("+
      ["pc_acc_contador",fixture.company,"pc_m_contador",contador,"CONTADOR"].map(quoted).join(",")+") ON CONFLICT(id) DO NOTHING;COMMIT;");
  }
  console.log("Fixtures autenticados",key);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  for (const k of process.argv.slice(2)) await createFixtures(k);
