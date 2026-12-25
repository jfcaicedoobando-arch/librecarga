// Exclusivo del laboratorio Docker del puente. No lee .env ni acepta una URL remota.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium } from "playwright";
import { checkNetwork, ports, serve, url } from "../../../scripts/puente/browser/apps.mjs";
import { sql } from "../../../scripts/puente/local-docker.mjs";
import { address, login, user } from "../../../scripts/puente/local-fixtures.mjs";

export async function laboratorio(prueba) {
  checkNetwork();
  assert.equal((await (await fetch(address("lc") + "/health", { redirect: "error" })).text()), "puente-local-lc");
  assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
  const org = randomUUID(), ref = org.slice(0, 8), rol = "ts9-" + ref;
  const admin = await user("lc", rol);
  sql("lc", `BEGIN;
    INSERT INTO organizations(id,nombre,rfc,onboarding_completado)
      VALUES('${org}', 'Finanzas ${ref}','PCO010101AA1',true);
    INSERT INTO organization_members(organization_id,user_id,role) VALUES('${org}','${admin}','admin_org');
    INSERT INTO user_roles(user_id,role) VALUES('${admin}','admin_org') ON CONFLICT(user_id) DO UPDATE SET role=EXCLUDED.role;
    INSERT INTO configuracion(organization_id,categoria,clave,valor) VALUES('${org}','empresa','rfc','"PCO010101AA1"');
    COMMIT;`);
  const session = await login("lc", rol);
  if (process.argv.includes("--alternativo")) ports.lc = 58537;
  const origin = url("lc");
  const stop = await serve("lc");
  let browser, page;
  const errores = [], salidas = [];
  try {
    browser = await chromium.launch({ args: ["--disable-background-networking", "--disable-component-update",
      "--host-resolver-rules=MAP lc.localhost 127.0.0.1, MAP * ~NOTFOUND"] });
    const context = await browser.newContext({
      serviceWorkers: "block", viewport: { width: 1440, height: 960 }, timezoneId: "America/Mexico_City",
      storageState: { cookies: [], origins: [{ origin, localStorage: [
        { name: "sb-lc-auth-token", value: JSON.stringify(session) },
      ] }] },
    });
    await context.route("**/*", (r) => {
      const destino = new URL(r.request().url()).origin;
      if (r.request().url() === origin + "/functions/v1/exchange-rates") {
        return r.fulfill({json:{usdMxn:20,eurMxn:22,es_fallback:false}});
      }
      if (destino === origin) return r.continue();
      salidas.push(destino);
      return r.abort();
    });
    await context.routeWebSocket("**/*", s => s.close());
    page = await context.newPage();
    page.setDefaultTimeout(20000);
    page.on("response", r => {
      if (r.status() >= 400) errores.push(r.status()+" "+new URL(r.url()).pathname);
    });
    page.on("pageerror", (e) => errores.push(e.message));
    const go = path => page.goto(origin + path, {waitUntil:"domcontentloaded"});
    await prueba({ admin, org, ref, page, go, token: session.access_token, origin });
    assert.deepEqual(errores, []);
    assert.deepEqual(salidas, []);
  } finally {
    await browser?.close();
    stop();
  }
}
