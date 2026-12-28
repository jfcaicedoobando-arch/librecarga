import { verified } from "../evidence-case.mjs";
// Ejecutar con Node después de browser/run.mjs --built. Sólo consulta datos del laboratorio.
// Las únicas simulaciones son dos errores del auxiliar y lecturas de una bandeja concurrente.
import assert from "node:assert/strict";
import path from "node:path";
import { out } from "../browser/apps.mjs";
import { runLocal } from "../browser/driver.mjs";
import { withExerciseReader } from "./lector-ejercicio.mjs";

const button = (target, name) => target.getByRole("button", { name, exact: typeof name === "string" });
const filter = page => page.locator("select:has(option[value=approved])");
const detail = page => page.getByRole("region", { name: /^Detalle de / });
const snap = (page, name) => page.screenshot({ path: path.join(out, "regresion19-" + name + ".png") });
const inFocus = locator => locator.evaluate(el => el === document.activeElement);
const keyboard = async (page, locator) => {
  await locator.focus();
  await page.keyboard.press("Enter");
};
const isBridge = (res, action, metric) => {
  if (res.request().method() !== "POST" || !res.url().endsWith("/librepaq-sync")) return false;
  const call = res.request().postDataJSON();
  return call.action === action && call.metric === metric;
};

async function focus(lp) {
  const page = lp.page;
  for (const viewport of [{ width: 1440, height: 960 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    if (viewport.width === 390) await lp.go("/integraciones/librecarga");
    const row = button(page, /^Revisar UI-/).first();
    await row.waitFor();
    assert.ok(await row.evaluate(el => {
      const box = el.getBoundingClientRect();
      return box.left >= 0 && box.right <= innerWidth && el.closest("table").parentElement.scrollLeft === 0;
    }), "Detalle visible sin desplazamiento horizontal");
    assert.match(await row.getAttribute("aria-label"), /Aprobada .*versión \d+/);
    await keyboard(page, row);
    const region = detail(page), close = button(region, "Cerrar detalle");
    await close.waitFor();
    await page.waitForFunction(() => document.activeElement?.getAttribute("role") === "region");
    assert.ok(await inFocus(region));
    const box = await close.boundingBox();
    assert.ok(box && box.y >= 0 && box.y + box.height <= viewport.height, "Cerrar detalle fuera de pantalla");
    await page.keyboard.press("Tab");
    assert.ok(await inFocus(close), "Tab debe saltar al control de cierre, no a la siguiente fila");
    await snap(page, "UI-05-" + viewport.width);
    await page.keyboard.press("Enter");
    await region.waitFor({ state: "detached" });
    assert.ok(await inFocus(row), "Falta devolver el foco a la fila original");
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  console.log("UI-05 · Apertura, foco visible y retorno con teclado en escritorio y móvil.");
}

async function receipts(lc, lp) {
  await lc.getByRole("tab", { name: "Movimientos" }).click();
  await filter(lp).selectOption("approved");
  const rep = "PC724-BBVA-01";
  const rows = lp.getByRole("row").filter({ hasText: "Complemento de pago" }).filter({ hasText: rep });
  const approved = lc.getByRole("listitem").filter({has:lc.getByText("Aprobado",{ exact:true })});
  const items = button(approved, /^REP · PC724-BBVA-01/);
  await rows.nth(1).waitFor();
  await items.nth(1).waitFor();
  assert.equal(await rows.count(), 2);
  assert.equal(await items.count(), 2);
  for (const [name, date, state] of [["Alta", "2026-11-13", "active"], ["Baja", "2026-11-16", "cancelled"]]) {
    const displayed = date.split("-").reverse().join("/");
    const item = items.filter({ hasText: name });
    await item.waitFor();
    assert.ok((await item.innerText()).includes(displayed));
    const li = item.locator("xpath=ancestor::li[1]");
    await li.getByText("Aprobado", { exact: true }).waitFor();
    const [response] = await Promise.all([lc.waitForResponse(r => isBridge(r, "detail")), keyboard(lc, item)]);
    const received = await response.json();
    assert.equal(received.state, state);
    assert.equal(received.cancelledOn || received.date, date);
    assert.equal(received.amount, 58);
    assert.equal(received.currency, "MXN");
    assert.equal(received.rate, 1);
    const amount = li.getByText(/^13\/11\/2026 · .*58\.00/);
    await amount.waitFor();
    assert.doesNotMatch(await amount.innerText(), /\bTC\b/);
    if (state === "cancelled") await li.getByText("Baja · " + displayed, { exact: true }).waitFor();
    await snap(lc, "UI-01-LC-" + name);
    const row = rows.filter({ hasText: name });
    await row.waitFor();
    assert.match(await row.innerText(), /Aprobada/);
    assert.ok((await row.innerText()).includes(date));
    const open = button(row, /^Revisar PC724-BBVA-01/);
    await keyboard(lp, open);
    const region = detail(lp);
    await region.getByText(state === "active" ? "Póliza registrada" : "Reversión registrada", { exact: true }).waitFor();
    if (state === "cancelled") {
      await region.getByText(date, { exact: true }).first().waitFor();
      await region.getByText("Póliza revertida", { exact: true }).first().waitFor();
      assert.doesNotMatch(await region.innerText(), /Póliza por revertir|reversión propuesta/i);
    }
    await snap(lp, "UI-01-LP-" + name);
    await keyboard(lp, button(region, "Cerrar detalle"));
    await region.waitFor({ state: "detached" });
  }
  console.log("UI-01 · Alta del REP el 13 y baja aprobada el 16 en ambos sistemas. Reversión registrada.");
}

async function journal(page) {
  const day = "2026-11-30";
  await page.getByRole("tab", { name: "Conciliación" }).click();
  await page.getByLabel("Saldo al cierre del día").fill("30/11/2026");
  await page.getByRole("table", { name: /2026-11-30/ }).waitFor();
  await page.getByText("Pendientes de revisión en LibrePaq").waitFor();
  const initialViewport = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 910 });
  const delta = page.getByRole("table", { name: /2026-11-30/ }).locator("tbody tr:first-child td:last-child");
  assert.ok(await delta.evaluate(el => el.getBoundingClientRect().right <= innerWidth &&
    el.closest("table").parentElement.scrollWidth <= el.closest("table").parentElement.clientWidth));
  if (initialViewport) await page.setViewportSize(initialViewport);
  const costs = button(page, "Costos facturados del mes");
  const refresh = button(page, "Actualizar saldos");
  const retry = button(page, "Reintentar auxiliar");
  const title = page.getByRole("heading", { name: /Auxiliar de LibrePaq · Costos/ });
  const calls = [];
  let fail = true;
  await page.route("**/librepaq-sync", route => {
    const request = route.request();
    if (request.method() !== "POST") return route.fallback();
    const payload = request.postDataJSON();
    if (payload.action === "reconciliation") {
      calls.push([payload.period, payload.metric, payload.page]);
      if (payload.metric === "costs" && fail) {
        fail = false;
        return route.fulfill({ status: 503, json: { error: "Auxiliar en mantenimiento (simulado)" } });
      }
    }
    return route.fallback();
  });
  const confirm = async control => {
    const [res] = await Promise.all([
      page.waitForResponse(r => isBridge(r, "reconciliation", "costs")), control.click(),
    ]);
    assert.equal(res.status(), 200);
    await title.waitFor();
    assert.equal(await costs.getAttribute("aria-pressed"), "true");
    assert.equal(await retry.count(), 0);
  };
  await costs.click();
  await retry.waitFor();
  await snap(page, "UI-03-fallo");
  await confirm(refresh);
  assert.equal(calls.filter(([, metric]) => !metric).length, 1);
  fail = true;
  await refresh.click();
  await retry.waitFor();
  await confirm(retry);
  assert.deepEqual(calls.filter(([, metric]) => metric), Array(4).fill([day, "costs", 0]));
  assert.equal(calls.filter(([period, metric]) => !metric && period === day).length, 2);
  await snap(page, "UI-03-recuperado");
  console.log("UI-03 · Actualizar saldos y Reintentar auxiliar recuperan el mismo concepto, página y corte.");
}

async function draft(page) {
  await filter(page).selectOption("pending");
  const open = button(page, /^Revisar LAB · Pendiente/).first();
  await open.click();
  const date = page.getByLabel("Fecha de contabilización"), reason = page.getByLabel("Motivo del rechazo");
  const message = "Falta completar la contrapartida de anticipo";
  const initial = await date.inputValue();
  assert.notEqual(initial, "2027-03-17");
  await reason.fill(message);
  await date.fill("2027-03-17");
  await button(page, "Configuración").click();
  await page.getByText(/Equivalencias configuradas/).waitFor();
  const key = page.locator("[list=lc-claves]");
  const account = page.getByLabel("Cuenta afectable de LibrePaq");
  await key.fill(" mode:Aéreo ");
  await page.getByLabel("Segmento de negocio").waitFor();
  await key.blur();
  assert.equal(await key.inputValue(), "mode:Aéreo");
  verified("H11");
  const keys = await page.locator("#lc-claves option").evaluateAll(opts => opts.map(o => o.value));
  assert.ok(keys.includes("mode:Aéreo") && keys.includes("mode:Marítimo"));
  verified("H10");
  assert.ok(!keys.includes("party:supplier:83380000-0000-4000-8000-000000000721"));
  await key.fill("clearing:receipt");
  await account.selectOption("pc_collection_bank");
  await page.getByRole("alert").filter({ hasText: "La cuenta de enlace PUE" }).waitFor();
  const save = button(page, "Guardar equivalencia");
  assert.equal(await save.isDisabled(), true);
  await snap(page, "FIN-02-cuenta-incompatible");
  await account.selectOption("pc_collection_clearing");
  assert.equal(await save.isEnabled(), true);
  console.log("FIN-02 · Avisa y bloquea banco como enlace PUE. Acepta la cuenta de tránsito sin guardar cambios.");
  await key.fill("role:advance_supplier");
  await button(page, "Bandeja").click();
  await button(page, "Cerrar detalle").waitFor();
  assert.equal(await reason.inputValue(), message);
  assert.equal(await date.inputValue(), "2027-03-17");
  await snap(page, "UI-04-retorno");
  await button(page, "Cerrar detalle").click();
  await open.click();
  assert.equal(await date.inputValue(), initial);
  assert.equal(await reason.inputValue(), "");
  await button(page, "Cerrar detalle").click();
  console.log("UI-04 · El borrador sobrevive a Configuración y se limpia al cerrar la revisión.");
}

async function pagination(page) {
  await filter(page).selectOption("approved");
  await button(page, /^Revisar UI-/).first().waitFor();
  let count = 26;
  const calls = [];
  await page.route("**/rest/v1/lc_proposals?**", route => {
    const request = route.request(), params = new URL(request.url()).searchParams;
    if (request.method() !== "GET" || params.get("status") !== "eq.pending") return route.fallback();
    const offset = Number(params.get("offset") || 0);
    const limit = Number(params.get("limit") || 25);
    const rows = Array.from({ length: Math.max(0, Math.min(limit, count - offset)) }, (_, i) => ({
      id: "caso-" + (offset + i + 1), source: "ejemplo", company_id: "pc_empresa_a", kind: "purchase",
      version: 1, status: "pending", updated_at: "2026-11-10T12:00:00Z",
      data: { reference: "EJEMPLO-" + (offset + i + 1), state: "active", date: "2026-11-10", amount: 100, currency: "MXN" },
    }));
    calls.push([offset, count, rows.length]);
    const range = rows.length ? offset + "-" + (offset + rows.length - 1) + "/" + count : "*/" + count;
    return route.fulfill({ status: 206, json: rows, headers: { "content-range": range } });
  });
  await filter(page).selectOption("pending");
  await button(page, "Actualizar").click();
  await button(page, /^Revisar EJEMPLO-1 ·/).waitFor();
  await button(page, "Siguiente").click();
  await button(page, /^Revisar EJEMPLO-26 ·/).click();
  await detail(page).waitFor();
  await snap(page, "UI-02-antes");
  count = 25;
  await button(page, "Actualizar").click();
  await page.getByText("Página 1 de 1", { exact: true }).waitFor();
  assert.deepEqual(calls.slice(-2), [[25, 25, 0], [0, 25, 25]]);
  assert.equal(await detail(page).count(), 0);
  assert.equal(await button(page, /^Revisar EJEMPLO-/).count(), 25);
  assert.equal(await page.getByText("No hay propuestas para este estado.").count(), 0);
  await snap(page, "UI-02-después");
  console.log("UI-02 · Al desaparecer la propuesta 26 se cierra el detalle y se vuelven a consultar las 25 pendientes.");
}

await runLocal(open => withExerciseReader("lp-contador", async () => {
  const lp = await open("lp", "lp-contador", "/integraciones/librecarga");
  const lc = await open("lc", "lc-admin", "/contabilidad/librepaq");
  try {
    await lp.page.getByRole("region", { name: "Reconstrucción contable" }).waitFor();
    await button(lc.page, "Sincronizar ahora").waitFor();
    await focus(lp);
  verified("H12");
    await receipts(lc.page, lp.page);
    await journal(lc.page);
  verified("H13");
    await draft(lp.page);
    await pagination(lp.page);
    assert.deepEqual([lp.errors, lc.errors], [[], []]);
    assert.deepEqual(lp.issues, []);
    assert.deepEqual(lc.issues, Array(2).fill(["/functions/v1/librepaq-sync", 503]));
  } finally {
    await Promise.all([lp.close(), lc.close()]);
  }
}));
