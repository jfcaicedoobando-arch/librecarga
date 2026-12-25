// Prueba de portales con GoTrue, PostgREST y PostgreSQL del puente Docker.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect } from "@playwright/test";
import { preview } from "vite";
import { checkNetwork, out } from "../../../scripts/puente/browser/apps.mjs";
import { password } from "../../../scripts/puente/local-config.mjs";
import { sql } from "../../../scripts/puente/local-docker.mjs";
import { address, call, email, user } from "../../../scripts/puente/local-fixtures.mjs";

checkNetwork();
assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
assert.equal(await (await fetch(address("lc") + "/health", { redirect: "error" })).text(), "puente-local-lc");
const folder = join(out, "lc");
const { origin } = JSON.parse(readFileSync(join(folder, "puente-local.json"), "utf8"));
assert.match(origin, /^http:\/\/lc\.localhost:5853[17]$/);
const port = 58539;
const roles = { cliente: "/portal/embarques", broker: "/broker", agente_carga: "/agente/embarques" };

async function crearOrganizacion() {
  const org = randomUUID();
  const tag = org.slice(0, 8);
  const ids = {};
  const cuentas = {};
  for (const role of Object.keys(roles)) {
    cuentas[role] = "portal-" + tag + "-" + role;
    ids[role] = await user("lc", cuentas[role]);
  }
  const [empresa, broker, agente, proveedor, cliente, otro, embarque] = Array.from({ length: 7 }, () => randomUUID());
  const expediente = "ELPRT" + parseInt(tag, 16);
  const factura = randomUUID();
  const nombre = "Empresa " + tag;
  sql("lc", `BEGIN;
    INSERT INTO organizations(id,nombre,onboarding_completado) VALUES ('${org}','Portal ${tag}',true);
    INSERT INTO user_roles(user_id,role) VALUES ('${ids.cliente}','cliente'), ('${ids.broker}','broker'),
      ('${ids.agente_carga}','agente_carga') ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
    INSERT INTO clientes(id,nombre,organization_id,email) VALUES
      ('${cliente}','Cliente ${tag}','${org}','${email(cuentas.cliente)}'), ('${otro}','Sin vínculo ${tag}','${org}','otro-${tag}@example.test');
    INSERT INTO client_users(cliente_id,user_id,organization_id) VALUES ('${cliente}','${ids.cliente}','${org}');
    INSERT INTO proveedores(id,nombre,organization_id,email,tipo) VALUES ('${proveedor}','Proveedor ${tag}','${org}','${email(cuentas.agente_carga)}','Agente de Carga');
    INSERT INTO costeo_agentes(id,proveedor_id,nombre,organization_id) VALUES ('${agente}','${proveedor}','Agente ${tag}','${org}');
    INSERT INTO agente_users(agente_id,user_id,organization_id) VALUES ('${agente}','${ids.agente_carga}','${org}');
    INSERT INTO crm_brokers(id,organization_id,user_id,nombre,email,comision_pct) VALUES
      ('${broker}','${org}','${ids.broker}','Broker ${tag}','${email(cuentas.broker)}',3);
    INSERT INTO crm_empresas(id,organization_id,nombre,broker_id) VALUES
      ('${empresa}','${org}','${nombre}','${broker}'), (gen_random_uuid(),'${org}','Sin vínculo ${tag}',null);
    INSERT INTO embarques(id,expediente,cliente_id,agente_id,organization_id,modo,tipo,estado,incoterm) VALUES
      ('${embarque}','${expediente}','${cliente}','${agente}','${org}','Marítimo','Importación','Confirmado','FOB'),
      (gen_random_uuid(),'ELINV${parseInt(tag, 16)}','${otro}',null,'${org}','Marítimo','Importación','Confirmado','FOB');
    SET LOCAL ROLE postgres;
    INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,embarque_id,numero,
      fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,uuid_fiscal,timbrado_en)
      VALUES ('${factura}','${org}','${cliente}','Cliente ${tag}','${embarque}','PRT-${tag}',
        fecha_negocio_mx(),fecha_negocio_mx()+15,'MXN',1000,160,1160,'Emitida',gen_random_uuid()::text,now());
  COMMIT;`);
  return { cuentas, ids, expediente, nombre, embarque, empresa, factura, org, agente };
}

async function comprobarSesion(browser, role, actual, otra) {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "America/Mexico_City" });
  const failures = [];
  await ctx.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    return route.continue();
  });
  await ctx.routeWebSocket("**/*", socket => socket.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  page.on("pageerror", e => failures.push(e.message.slice(0, 100)));
  page.on("response", r => {
    if (r.status() >= 400) failures.push([new URL(r.url()).pathname, r.status()]);
  });
  try {
    // Entrar por enlace profundo permite comprobar el guard y el redireccionamiento.
    await page.goto(origin + roles[role], { waitUntil: "domcontentloaded" });
    await page.locator("#email").fill(email(actual.cuentas[role]));
    await page.locator("#password").fill(password);
    const auth = page.waitForResponse(r => new URL(r.url()).pathname === "/auth/v1/token");
    await page.locator("form button[type=submit]").first().click();
    const session = await (await auth).json();
    assert.equal(session.user?.id, actual.ids[role]);
    await page.waitForURL(origin + roles[role]);
    const label = role === "broker" ? "nombre" : "expediente";
    await expect(page.getByText(actual[label], { exact: true }).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(otra[label])).toHaveCount(0);

    // Contrastar el listado completo sin filtros de la UI con la sesión del formulario.
    const token = session.access_token;
    const visible = await call("lc", "/rest/v1/embarques?select=id", { token });
    assert.equal(visible.status, 200);
    assert.deepEqual(visible.data, role === "broker" ? [] : [{ id: actual.embarque }]);
    const invoice = await call("lc", "/rest/v1/facturas?select=id", { token });
    assert.equal(invoice.status, 200);
    assert.deepEqual(invoice.data, role === "cliente" ? [{ id: actual.factura }] : []);
    if (role === "cliente") {
      await page.getByRole("link", { name: "Ver embarque " + actual.expediente }).press("Enter");
      await page.waitForURL(origin + "/portal/embarques/" + actual.embarque);
      await expect(page.getByText(actual.expediente, { exact: true }).first()).toBeVisible();
    }
    if (role === "agente_carga") {
      const profile = await call("lc", "/rest/v1/rpc/get_current_agente_context", { token, method: "POST", body: {} });
      assert.equal(profile.status, 200);
      assert.deepEqual(profile.data.map(r => [r.agente_id, r.organization_id]), [[actual.agente, actual.org]]);
    }
    if (role === "broker") {
      const mine = await call("lc", "/rest/v1/rpc/broker_mis_empresas_pagina", { token, method: "POST", body: { p_pagina: 0 } });
      assert.equal(mine.status, 200);
      assert.equal(mine.data.total, 1);
      assert.equal(mine.data.filas[0].id, actual.empresa);
    }
    assert.deepEqual(failures, []);
    console.log("PASS", role, roles[role]);
  } catch (e) {
    console.error(role, new URL(page.url()).pathname, failures, (await page.locator("body").innerText()).slice(0, 350));
    throw e;
  } finally {
    await ctx.close();
  }
}

// Conservar el origen compilado para Supabase sin iniciar otro servidor en ese puerto.
const server = await preview({
  root: out, configFile: false, envDir: false, publicDir: false,
  build: { outDir: folder },
  preview: {
    host: "127.0.0.1", port, strictPort: true,
    proxy: { "^/(auth|rest|storage|functions)/v1/": address("lc") },
  },
});
try {
  const browser = await chromium.launch({ args: [
    "--disable-background-networking", "--disable-component-update", "--no-proxy-server",
    `--host-resolver-rules=MAP ${new URL(origin).host} 127.0.0.1:${port}, MAP * ~NOTFOUND`,
  ] });
  try {
    const a = await crearOrganizacion();
    const b = await crearOrganizacion();
    for (const role of Object.keys(roles)) {
      await comprobarSesion(browser, role, a, b);
      await comprobarSesion(browser, role, b, a);
    }
  } finally {
    await browser.close();
  }
} finally {
  await server.close();
}
