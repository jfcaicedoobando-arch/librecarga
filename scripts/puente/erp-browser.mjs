// Ejecutar únicamente sobre el laboratorio vacío y autenticado del puente.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chromium, expect } from "@playwright/test";
import { checkNetwork, serve, url } from "./browser/apps.mjs";
import { sql } from "./local-docker.mjs";
import { password } from "./local-config.mjs";
import { address, email, user } from "./local-fixtures.mjs";

checkNetwork();
assert.equal(sql("lc", "SHOW cron.launch_active_jobs"), "off");
assert.equal(await (await fetch(address("lc") + "/health", { redirect: "error" })).text(), "puente-local-lc");

const org = randomUUID();
const tag = org.slice(0, 8);
const administrator = "ts9-" + tag;
const supervisor = "ts9s-" + tag;
const uid = await user("lc", administrator);
const su = await user("lc", supervisor);
sql("lc", `BEGIN;
  INSERT INTO organizations(id,nombre,onboarding_completado) VALUES ('${org}','Control ${tag}',false);
  INSERT INTO organization_members(organization_id,user_id,role)
    VALUES ('${org}','${uid}','admin_org'),('${org}','${su}','admin_org');
  INSERT INTO user_roles(user_id,role) VALUES ('${uid}','admin_org'),('${su}','super_admin')
    ON CONFLICT(user_id) DO UPDATE SET role=excluded.role;
  INSERT INTO super_admin_org_activa(user_id,organization_id) VALUES('${su}','${org}');
COMMIT;`);

const origin = url("lc");
const stop = await serve("lc");
const failures = [];
const browser = await chromium.launch({ args: [
  "--disable-background-networking", "--disable-component-update",
  "--host-resolver-rules=MAP lc.localhost 127.0.0.1, MAP * ~NOTFOUND",
] });
async function session() {
  const ctx = await browser.newContext({ serviceWorkers: "block", timezoneId: "America/Mexico_City" });
  await ctx.route("**/*", (route) => {
    const target = new URL(route.request().url());
    if (target.origin !== origin) return route.abort();
    if (target.pathname === "/functions/v1/exchange-rates") {
      return route.fulfill({ json: { usdMxn: 18.5, eurMxn: 20, es_fallback: false } });
    }
    return route.continue();
  });
  await ctx.routeWebSocket("**/*", (socket) => socket.close());
  const page = await ctx.newPage();
  page.setDefaultTimeout(20_000);
  page.on("pageerror", (e) => failures.push(e.message.slice(0, 120)));
  page.on("response", (r) => {
    if (r.status() >= 400) failures.push([new URL(r.url()).pathname, r.status()]);
  });
  const go = (path) => page.goto(origin + path, { waitUntil: "domcontentloaded" });
  async function signIn(role) {
    await go("/login");
    await page.locator("#email").fill(email(role));
    await page.locator("#password").fill(password);
    await page.locator("form button[type=submit]").first().click();
  }
  return { page, go, signIn };
}

try {
  const { page, go, signIn } = await session();
  await go("/");
  await expect(page.getByRole("button", { name: "Demo no disponible" }).first()).toBeDisabled();
  await page.getByRole("link", { name: "Aviso de privacidad" }).first().click();
  await page.waitForURL(origin + "/legal/privacidad");
  await expect(page.getByText(/revisión legal/).first()).toBeVisible();
  console.log("marketing, legal");
  await signIn(administrator);
  await page.locator("#onb-rfc").fill("LAB010101AA1");
  await page.locator("#onb-direccion").fill("Calle control 123, CDMX, 06000");
  await page.getByRole("button", { name: "Guardar y continuar" }).click();
  await page.waitForURL(origin + "/inicio");
  assert.equal(sql("lc", `SELECT onboarding_completado AND rfc='LAB010101AA1' FROM organizations WHERE id='${org}'`), "t");
  await expect(page.getByText(/Sin embarques activos con llegada prevista/).first()).toBeVisible();
  console.log("auth, onboarding, dashboard");

  await go("/configuracion");
  // El RFC de encabezados de PDF se configura por separado del RFC de alta.
  await page.locator('input[name="rfc"]').fill("LAB010101AA1");
  const name = page.locator('input[name="nombre"]');
  await name.fill("Prueba de facturación " + tag);
  await page.getByRole("button", { name: /Guardar/ }).first().click();
  await expect.poll(() => sql("lc", `SELECT valor #>> '{}' FROM configuracion
    WHERE categoria='empresa' AND clave='nombre' AND organization_id='${org}'`)).toBe("Prueba de facturación " + tag);
  await page.reload();
  await expect(page.locator('input[name="rfc"]')).toHaveValue("LAB010101AA1");
  await expect(name).toHaveValue("Prueba de facturación " + tag);
  console.log("configuracion");

  for (const [area, path, result] of [
    ["catalogos", "/costeo/navieras", /Aún no hay navieras/],
    ["presupuesto", "/profit/presupuesto", /Total mes/],
    ["profit", "/profit/estado-resultados", /Sin embarques con ETA/],
    ["reportes", "/reportes/cartera", /Sin saldos pendientes con estos filtros/],
    ["cierre", "/reportes/cierre-mensual", /Sin embarques con ETA/],
    ["dashboardEjecutivo", "/profit/dashboard", /Resultados del mes/],
    ["direccion", "/dashboard", /Sin datos del mes/],
    ["auditoria", "/auditoria", /Contenedor sin fechas/],
    ["contabilidad", "/contabilidad/librepaq", /Vincular empresa/],
  ]) {
    const start = performance.now();
    await go(path);
    await expect(page.getByText(result).first()).toBeVisible({ timeout: 30_000 });
    if (area === "dashboardEjecutivo") {
      await expect(page.getByText("Runway — Días de operación")).toBeVisible();
      await expect(page.getByText("N/D", { exact: true }).first()).toBeVisible();
    }
    console.log(area, Math.round(performance.now() - start), "ms");
  }

  await go("/profit/presupuesto");
  const month = page.locator('input[aria-label^="Monto de "]').first();
  await month.fill("123.45");
  await month.blur();
  await expect.poll(() => sql("lc", `SELECT monto_mxn::text FROM presupuesto_mensual
    WHERE organization_id='${org}'`)).toBe("123.45");
  await page.reload();
  await expect(month).toHaveValue("123.45");
  // La organización nueva empieza sin movimientos. Verificar el segundo estado
  // con 1,001 CFDI sintéticos para cruzar la primera página de PostgREST.
  const customer = randomUUID();
  const shipment = randomUUID();
  const seed = performance.now();
  sql("lc", `BEGIN; SET LOCAL ROLE postgres;
    INSERT INTO clientes(id, organization_id, nombre, email)
      VALUES ('${customer}','${org}','Cliente laboratorio','cartera-${tag}@example.test');
    INSERT INTO embarques(id, organization_id, cliente_id, expediente, modo, tipo, estado)
      VALUES ('${shipment}','${org}','${customer}','ELIMP00724','Marítimo','Importación','Confirmado');
    INSERT INTO facturas(id,organization_id,cliente_id,cliente_nombre,rfc_cliente,numero,embarque_id,
      fecha_emision,fecha_vencimiento,moneda,subtotal,iva,total,estado,metodo_pago)
    SELECT gen_random_uuid(),'${org}','${customer}','Cliente laboratorio','BBB010101BBB','TS9-'||n,'${shipment}',
      (now() AT TIME ZONE 'America/Mexico_City')::date,current_date+30,'MXN',100,16,116,'Borrador','PPD'
      FROM generate_series(1,1001) AS n;
    INSERT INTO conceptos_factura(factura_id,organization_id,embarque_id,descripcion,cantidad,precio_unitario,total,moneda)
      SELECT id,organization_id,embarque_id,'Flete',1,100,100,'MXN' FROM facturas WHERE organization_id='${org}';
    UPDATE facturas SET estado='Emitida',uuid_fiscal=gen_random_uuid()::text,ambiente='sandbox'
      WHERE organization_id='${org}';
    COMMIT;`);
  console.log("Datos de volumen", Math.round(performance.now() - seed), "ms");
  await go("/profit/estado-resultados");
  await page.getByLabel(/Fuente devengada/).click();
  await expect(page.getByText(/100,100\.00/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  await go("/reportes/cartera");
  await expect(page.getByText(/116,116\.00/).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
  console.log("1,001 facturas · EERR sin IVA y cartera con IVA");
  const platform = await session();
  await platform.signIn(supervisor);
  await platform.page.waitForURL(origin + "/admin");
  await platform.go("/admin/organizaciones");
  await platform.page.getByPlaceholder(/Buscar por nombre o RFC/).fill(tag);
  await expect(platform.page.getByRole("row").filter({ hasText: new RegExp(tag, "i") })).toHaveCount(1);
  console.log("admin");
  assert.deepEqual(failures, []);
} finally {
  await browser.close();
  stop();
}
