import { matchesDirectoryQuery } from "./directory-query.mjs";
import assert from "node:assert/strict";
import { join } from "node:path";
import { forbidden, lp, ok } from "./fixtures.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const endpoints = { lc: "/admin/integraciones", lp: "/admin?tab=integrations" };

async function control(view, key, width, t, out) {
  const page = view.page;
  const origin = key === "lc";
  const search = origin ? page.getByLabel("Buscar organización o RFC") : page.locator("#admin-integrations-search");
  const openDetail = button(page, (origin ? "Ver integración de " : "Ver detalle de ") + t.name);
  const items = page.getByRole("button", { name: origin ? /^Ver integración de / : /^Ver detalle de / });
  // Una primera pintura del campo no garantiza que la sesión y el directorio hayan terminado de cargar.
  await items.first().waitFor({ state: "visible", timeout: 40000 });
  await search.waitFor({ state: "visible" });
  const [filtered] = await Promise.all([
    page.waitForResponse(response => {
      const request = response.request();
      if (request.method() !== "POST") return false;
      const path = new URL(response.url()).pathname;
      if (!path.endsWith(origin ? "/librepaq-sync" : "/lc_admin_panel")) return false;
      return matchesDirectoryQuery(key, request.postDataJSON(), t.slug);
    }).catch(async error => {
      const retained = await search.inputValue({ timeout: 1000 }).catch(() => null) === t.slug;
      throw new Error(`Faltó respuesta filtrada en ${key}, ancho ${width}, filtro conservado ${retained}`, { cause: error });
    }),
    (async () => {
      await search.fill(t.slug);
      if (origin || width !== 1440) return;
      // Al recuperar el foco Supabase vuelve a comprobar el perfil. Un rol intermedio
      // desmontaba el directorio antes de consultar la búsqueda recién escrita.
      const [profile] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "GET" &&
          new URL(r.url()).pathname.endsWith("/user_profiles")),
        page.evaluate(() => window.dispatchEvent(new Event("visibilitychange"))),
      ]);
      assert.equal(profile.status(), 200);
    })(),
  ]);
  assert.equal(filtered.status(), 200);
  assert.equal(await search.inputValue(), t.slug);
  await items.nth(1).waitFor({ state: "hidden" });
  await openDetail.waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "Ancho " + key);
  await page.screenshot({ path: join(out, key + "-" + width + ".png"), animations: "disabled" });
  await openDetail.click();
  const dialog = page.getByRole("dialog").last();
  const suspend = origin ? "Suspender envíos" : "Suspender recepción";
  const resume = origin ? "Reanudar envíos" : "Reanudar recepción";
  const reason = dialog.getByLabel("Motivo");
  await button(dialog, suspend).click();
  await reason.fill("QA");
  assert.equal(await button(dialog, "Confirmar suspensión").isEnabled(), false);
  await button(dialog, "Cancelar").click();
  assert.equal(await button(dialog, resume).count(), 0);
  // Probar el ciclo completo en ambas dimensiones. La lectura posterior usa otra sesión autenticada.
  for (const [action, confirmation, next, suspended] of [
    [suspend, "Confirmar suspensión", resume, true], [resume, "Confirmar reanudación", suspend, false],
  ]) {
    await button(dialog, action).click();
    await reason.fill("Revisión de servicio en laboratorio");
    await button(dialog, confirmation).click();
    await button(dialog, next).waitFor();
    const record = await t.detail(key);
    assert.equal(origin ? record.suspended : record.localSuspended, suspended);
  }
  assert.equal(await dialog.getByRole("button", { name: /Aprobar|Rechazar|Desvincular|Generar código/ }).count(), 0);
  assert.ok(!(await dialog.innerText()).includes("REFERENCIA-PRIVADA"));
  await page.screenshot({ path: join(out, key + "-detalle-" + width + ".png"), animations: "disabled" });
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(view.errors, []);
  assert.ok(view.api.some(([, path, status]) => status === 200 &&
    path.endsWith(origin ? "/librepaq-sync" : "/lc_admin_action")));
}

export async function dashboards(open, t, width, out) {
  for (const key of ["lc", "lp"]) {
    const view = await open(key, key === "lc" ? t.actor.supervisor : t.actor.operator, endpoints[key], width);
    try {
      await control(view, key, width, t, out);
    } finally {
      await view.close();
    }
  }
}

export async function support(open, t) {
  const { company, rpc, panel, detail, actor, slug, ident } = t;
  const revision = (await detail("lp")).revision;
  const session = (action) => rpc("operator", "lc_support_session", { p_company: company, p_action: action });
  assert.equal(ok(await session("start")), company);
  assert.equal(ok(await session("status")), company);
  forbidden(await panel());
  forbidden(await t.action("lp", "suspend", revision));
  // Ni cerrar una pestaña ni borrar la marca local autoriza la sesión activa.
  const other = await open("lp", actor.operator, endpoints.lp);
  try {
    await other.page.locator("#admin-integrations-search").waitFor();
    assert.equal(ok(await session("end")), null);
    assert.equal((await detail("lp")).revision, revision);
    await other.go("/admin?tab=companies");
    await other.page.locator("#admin-companies-search").fill(slug);
    await button(other.page, "Inspeccionar " + t.name).first().click();
    await button(other.page, "Abrir en Modo Soporte").click();
    // Tras recargar, el panel también puede recuperar la sesión desde la base de datos.
    const exit = other.page.getByRole("button", { name: /^(Salir de|Terminar) Modo Soporte$/ });
    await exit.waitFor();
    const active = () => lp(`SELECT count(*) FROM lc_support_sessions WHERE actor='${ident.operator}' AND company_id='${company}'`);
    assert.equal(active(), "1");
    await other.go(endpoints.lp);
    await exit.waitFor();
    assert.equal(await other.page.locator("#admin-integrations-search").count(), 0);
    await exit.click();
    await exit.waitFor({ state: "hidden" });
    assert.equal(active(), "0");
    assert.deepEqual(other.errors, []);
  } finally {
    await other.close();
  }
}
