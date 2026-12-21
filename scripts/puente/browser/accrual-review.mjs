/** Run after local-review-sample.mjs. One synthetic approval only, never send anything outside the lab. */
import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { url } from "./apps.mjs";
import { sql } from "../local-docker.mjs";

const button = (scope, name) =>
  scope.getByRole("button", { name, exact: true });
const region = (page, name) => page.getByRole("region", { name, exact: true });
const elapsed = (since) => Math.round(performance.now() - since);
await runLocal(async (open) => {
  const co = sql(
    "lc",
    "SELECT company FROM lp_connections WHERE company LIKE 'review_%' AND state='paused' ORDER BY modified_at DESC LIMIT 1",
  );
  assert.match(co, /^review_[0-9a-f]{8}-[0-9a-f]{3}$/);
  const ledger = () =>
    sql(
      "lp",
      `SELECT count(distinct p.id),count(m.poliza_id),coalesce(sum(m.cargo-m.abono),0)::float
    FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${co}'`,
    );
  const items = JSON.parse(
    sql(
      "lp",
      `SELECT json_object_agg(id,data) FROM lc_proposals
    WHERE company_id='${co}' AND status='pending' AND kind='accrual_cost'`,
    ),
  );
  assert.equal(Object.keys(items).length, 30);
  assert.equal(ledger(), "0|0|0");
  const { page, errors } = await open(
    "lp",
    "lp-" + co,
    "/integraciones/librecarga",
  );
  const ids = async (selector, field) =>
    page
      .locator(selector)
      .evaluateAll((els, f) => els.map((el) => el.getAttribute(f)), field);
  const click = (name) => button(page, name).click();
  async function support() {
    await click("Ver soporte");
    const text = await region(page, "Soporte del movimiento").innerText();
    assert.match(text, /Expediente ELIMP/);
    assert.match(text, /Original .*Facturado .*Pendiente/);
  }
  try {
    const rowSelector = 'button[id^="lc-review-"]';
    await page.locator(rowSelector).first().waitFor();
    const t0 = performance.now();
    const individual = [];
    for (let i = 0; i < 2; i++) {
      if (i) {
        await click("Siguiente");
        await page
          .locator("#lc-review-" + individual[0])
          .waitFor({ state: "detached" });
        await page.locator(rowSelector).first().waitFor();
      }
      for (const id of await ids(rowSelector, "id")) {
        individual.push(id.slice("lc-review-".length));
        await page.locator("#" + id).click();
        await click("Previsualizar contabilización");
        await page
          .getByRole("alert")
          .filter({ hasText: "role:accrual_cost" })
          .waitFor();
        await click("Cerrar detalle");
      }
    }
    const individualMs = elapsed(t0);
    assert.deepEqual(individual.sort(), Object.keys(items).sort());
    console.log("Diagnóstico sin agrupación", individualMs);
    const t1 = performance.now();
    await click("Por causa");
    const group = page.locator('li[data-cause="map:role:accrual_cost"]');
    await group.getByText(/30 por revisar/).waitFor();
    await button(group, "Revisar ejemplo").click();
    await click("Previsualizar contabilización");
    await page
      .getByRole("alert")
      .filter({ hasText: "role:accrual_cost" })
      .waitFor();
    await click("Cerrar detalle");
    const affected = await ids("li[data-event]", "data-event");
    assert.equal(affected.length, 25);
    await click("Siguiente");
    affected.push(...(await ids("li[data-event]", "data-event")));
    assert.deepEqual(affected.sort(), individual);
    const groupedMs = elapsed(t1);
    console.log(
      JSON.stringify({
        individualMs,
        groupedMs,
        individual: individual.length,
        affected: affected.length,
      }),
    );
    await click("Volver a las causas");
    await button(group, "Ver afectados").click();
    const first = page.locator("li[data-event]").first();
    const excluded = await first.getAttribute("data-event");
    await button(first, "Excluir de revisión").click();
    await page.getByText("29 de 29 casos").waitFor();
    const selected = await first.getAttribute("data-event");
    assert.notEqual(selected, excluded);
    await button(first, "Revisar caso").click();
    await support();
    const dest = new URL(
      await page
        .getByRole("link", { name: "Abrir en LibreCarga" })
        .getAttribute("href"),
    );
    assert.equal(dest.origin, url("lc"));
    assert.equal(dest.searchParams.get("evento"), selected);
    const lc = await open("lc", "lc-" + co, dest.pathname + dest.search, 390);
    const part = items[selected].allocations[0];
    const source = region(lc.page, "Movimiento de origen");
    const shipment = source.getByRole("link", { name: part.reference });
    const path = "/embarques/" + part.shipmentId + "?tab=costos";
    assert.equal(await shipment.getAttribute("href"), path);
    await shipment.click();
    await lc.page.waitForURL(url("lc") + path);
    await lc.page
      .getByText(items[selected].reference, { exact: true })
      .first()
      .waitFor();
    assert.deepEqual(lc.errors, []);
    await lc.close();
    await click("Corregir equivalencias");
    assert.equal(
      await page.getByLabel("Clave de LibreCarga").inputValue(),
      "role:accrual_cost",
    );
    await page
      .getByLabel("Cuenta afectable de LibrePaq")
      .selectOption(co + "_p");
    await click("Guardar equivalencia");
    await page.getByText("Equivalencia actualizada.").waitFor();
    await click("Recalcular causas");
    await page
      .getByText(/0 conservan esta causa, 29 pasaron a otra revisión/)
      .waitFor();
    await click("Excepciones (1)");
    assert.equal(await first.getAttribute("data-event"), excluded);
    await click("Reincorporar");
    await click("Volver a las causas");
    const resolved = page.locator('li[data-cause="manual:accrual_cost"]');
    await resolved.getByText(/30 por revisar/).waitFor();
    assert.equal(ledger(), "0|0|0");
    await button(resolved, "Revisar ejemplo").click();
    const event = new URL(
      await page
        .getByRole("link", { name: "Abrir en LibreCarga" })
        .getAttribute("href"),
    ).searchParams.get("evento");
    await click("Previsualizar contabilización");
    await click("Aprobar propuesta");
    await button(page, "Cerrar detalle").waitFor({ state: "hidden" });
    assert.equal(ledger(), "1|2|0");
    await click("Bandeja");
    await page
      .locator('select:has(option[value="approved"])')
      .selectOption("approved");
    await page.locator("#lc-review-" + event).click();
    await click("Ver póliza");
    const journal = region(page, "Desglose de póliza");
    await journal.waitFor();
    assert.equal(await journal.getByRole("listitem").count(), 2);
    if (process.argv.includes("--exceptions")) {
      const { verifyApprovedHistory } = await import("./exceptions-review.mjs");
      await verifyApprovedHistory(page);
    }
    assert.equal(ledger(), "1|2|0");
    assert.deepEqual(errors, []);
    console.log(
      "Equivalencia, excepción, reingreso, expediente, aprobación y póliza con dos partidas en equilibrio.",
    );
  } catch (e) {
    console.error("Falló la revisión de la muestra", errors);
    throw e;
  }
});
