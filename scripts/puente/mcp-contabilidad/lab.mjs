import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkNetwork, url } from "../browser/apps.mjs";
import { docker, net, sql } from "../local-docker.mjs";
import { address, fixture } from "../local-fixtures.mjs";
import { iniciar } from "../rep/seed.mjs";
import { A, B } from "./fixtures.mjs";

export function local(target) {
  const u = new URL(target);
  if (
    u.username ||
    u.password ||
    ![address("lp"), address("lc"), url("lp"), url("lc"), "http://127.0.0.1:58541"].includes(u.origin)
  )
    throw Error("Destino fuera del laboratorio");
  return u;
}
export function route(link) {
  const u = local(link);
  assert.equal(u.origin, "http://127.0.0.1:58541");
  assert.ok(
    /^\/(polizas|add|integraciones\/librecarga|fiscal-bancos|cuentas|balanza|auxiliar)$/.test(u.pathname),
  );
  return u.pathname + u.search;
}
export async function onlyLocal() {
  checkNetwork();
  assert.ok(
    !Object.keys(process.env).some((k) =>
      /^(SENTRY_|(?:VITE_)?SUPABASE_|SUPABASE$|GH_TOKEN|GITHUB_TOKEN|PGPASSWORD|DATABASE_URL|OPENAI_API_KEY|LP_MCP_|LC_MCP_)/.test(k)
    ),
    "Inicia el proceso sin credenciales ni destinos heredados",
  );
  assert.throws(() => local("https://example.invalid/ficticio"), /fuera/);
  assert.equal(process.platform, "linux");
  assert.ok(
    !/^\S+\s+00000000\s+/m.test(readFileSync("/proc/net/route", "utf8")),
    "El cliente debe carecer de ruta externa",
  );
  assert.equal(net, "pc-puente-interno");
  for (const key of ["lp", "lc"]) {
    for (const service of ["db", "gateway", "rest", "auth", "storage", "edge"]) {
      const name = "pc-" + key + "-" + service;
      const meta = JSON.parse(docker(["inspect", name]).stdout)[0];
      assert.equal(meta.Config.Labels["dev.librecarga.puente-contable"], "local-v1");
      assert.equal(meta.State.Running, true);
      assert.deepEqual(Object.keys(meta.NetworkSettings.Networks), [net]);
    }
    assert.equal(
      sql(
        key,
        `SELECT (current_setting('server_version_num')::int/10000)::text||'|'||current_setting('cron.launch_active_jobs')||'|'||
      (SELECT count(*)>200 FROM puente_test.migrations)||'|'|| (to_regclass('public.${key === "lp" ? "polizas" : "facturas"}') IS NOT NULL)`,
      ),
      "17|off|true|true",
    );
    const response = await fetch(local(address(key) + "/health"), { redirect: "error" });
    assert.equal(await response.text(), "puente-local-" + key);
  }
  assert.equal(sql("lp", `select count(*) from companies where id in ('${A}','${B}')`), "2");
}
export async function setup() {
  await onlyLocal();
  sql(
    "lc",
    `BEGIN;
    INSERT INTO lp_connections(org,rfc,cutoff,state,conciliacion_2027,company,credential,suspended,remote_suspended)
      VALUES('${fixture.org}','${fixture.rfc}','2026-01-01','paused',true,'${A}','puente-simulado',false,false)
      ON CONFLICT(org) DO NOTHING; COMMIT;`,
  );
  const session = await iniciar();
  sql(
    "lp",
    `BEGIN;
    INSERT INTO public.user_profiles(id,email,platform_role,status)
      SELECT id::text,email,'NONE','ACTIVO' FROM auth.users WHERE email LIKE '%@puente.example.test'
      ON CONFLICT(id) DO UPDATE SET platform_role='NONE',status='ACTIVO';
    UPDATE companies SET name='Empresa MCP A' WHERE id='${A}';
    UPDATE lc_links SET cutoff='2026-01-01' WHERE company_id='${A}';
    COMMIT;`,
  );
  return session;
}
