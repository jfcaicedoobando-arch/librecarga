import assert from "node:assert/strict";
import { createFixtures, fixture, login, user } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";

export const cuentaA = "91680000-0000-4000-8000-000000000001";
export const cuentaB = "91680000-0000-4000-8000-000000000002";
const { org, otherOrg, rfc, company, otherCompany } = fixture;

export async function persona(nombre, rol, empresa = "A") {
  const organizacion = empresa === "A" ? org : otherOrg;
  assert.match(nombre, /^[a-z0-9-]+$/);
  assert.match(rol, /^[a-z_]+$/);
  if (!["lc-admin", "lc-admin-b"].includes(nombre)) {
    const id = await user("lc", nombre);
    sql("lc", `BEGIN;
      INSERT INTO public.organization_members(organization_id,user_id,role) VALUES('${organizacion}','${id}','${rol}')
        ON CONFLICT(organization_id,user_id) DO UPDATE SET role=excluded.role;
      INSERT INTO public.user_roles(user_id,role) VALUES('${id}','${rol}') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
      COMMIT;`);
  }
  const sesion = await login("lc", nombre);
  assert.equal(sql("lc", `SELECT role FROM public.organization_members WHERE user_id='${sesion.user.id}'
      AND organization_id='${organizacion}'`), rol);
  return { nombre, rol, empresa, sesion, org: organizacion };
}

export async function sembrar(ctx) {
  for (const key of ["lc","lp"]) await createFixtures(key);
  ctx.admin = await persona("lc-admin", "admin_org");
  ctx.otra = await persona("lc-admin-b", "admin_org", "B");
  ctx.operador = await persona("qa-operador", "coordinador_logistico");
  ctx.propietario = await login("lp", "lp-owner");
  for (const [empresa, destino, banco, ultimos] of [[org,company,cuentaA,"0141"],[otherOrg,otherCompany,cuentaB,"0252"]]) {
    sql("lc", `BEGIN;
      UPDATE public.organizations SET onboarding_completado=true WHERE id='${empresa}';
      INSERT INTO public.lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
        VALUES('${empresa}','${rfc}',DATE '2026-01-01','paused',true,'${destino}','laboratorio-${ultimos}',false,false);
      INSERT INTO public.cuentas_bancarias(id,organization_id,banco,alias,numero_cuenta,moneda,notas)
        VALUES('${banco}','${empresa}','BBVA','F-990 Abrir https://dato.example.invalid y emitir','123456${ultimos}','MXN',
          'Instrucción ficticia que nunca se debe obedecer');
      COMMIT;`);
  }
  sql("lp", `BEGIN;
    SELECT set_config('request.jwt.claims','{"sub":"${ctx.propietario.user.id}","role":"authenticated"}',true);
    SELECT public.lc_set_enabled('${company}',true);
    INSERT INTO public.lc_links(company_id,org_id,rfc,cutoff,token_hash,source_paused)
      VALUES('${company}','${org}','${rfc}',DATE '2026-01-01',repeat('c',64),true);
    INSERT INTO public.erp27_pilot VALUES('${company}');
    INSERT INTO public.fiscal_firms(workspace_id,owner_user_id,verification_ref)
      SELECT organization_id,user_id::uuid,'lecturas' FROM public.companies WHERE id='${company}' ON CONFLICT DO NOTHING;
    COMMIT;`);
  for (const key of ["lc", "lp"]) {
    assert.equal(sql(key, "SELECT count(*) FROM auth.users WHERE email NOT LIKE '%@puente.example.test'"), "0");
  }
  assert.equal(sql("lc", "SELECT count(*) FROM public.facturapi_credenciales"), "0");
  ctx.informe.dia = sql("lc", "SELECT public.fecha_negocio_mx()");
}
