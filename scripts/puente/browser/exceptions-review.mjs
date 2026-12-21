/** Ejecutar tras local-review-sample.mjs y antes de accrual-review.mjs --exceptions. */
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runLocal } from "./driver.mjs";
import { url } from "./apps.mjs";
import { sql } from "../local-docker.mjs";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const note = "Laboratorio · comprobar equivalencia de costos";
const ledger = (co) =>
  sql(
    "lp",
    `SELECT count(*),count(*) FILTER (WHERE kind='accrual_cost' AND status='pending' AND poliza_id IS NULL),
      (SELECT count(*) FROM polizas WHERE company_id='${co}'),
      (SELECT count(*) FROM lc_mappings WHERE company_id='${co}' AND key='role:accrual_cost')
    FROM lc_proposals WHERE company_id='${co}'`,
  );

async function history(scope) {
  await button(scope, "Ver bitácora").click();
  const log = scope.getByRole("region", { name: "Bitácora de seguimiento" });
  await log.getByText(note, { exact: true }).waitFor();
  assert.equal(await log.getByRole("listitem").count(), 5);
  const text = await log.innerText();
  for (const label of ["Tomó el caso", "Marcó listo para comprobar", "Reabrió el caso", "Inició el trabajo"]) {
    assert.ok(text.includes(label), label);
  }
}

// La revisión individual aprueba el primer evento por id. Ése es el caso
// que seguimos, aunque se aparte temporalmente del grupo y se reincorpore.
export async function verifyApprovedHistory(page) {
  await history(page);
  await button(page, "Excepciones").click();
  await page.getByText("Sin excepciones vigentes.", { exact: true }).waitFor();
  assert.equal(await page.locator("li[data-exception]").count(), 0);
  console.log("El caso aprobado salió del centro y la bitácora permanece en la bandeja.");
}

async function check(open) {
  const co = sql(
    "lc",
    "SELECT company FROM lp_connections WHERE company LIKE 'review_%' AND state='paused' ORDER BY modified_at DESC LIMIT 1",
  );
  assert.match(co, /^review_[0-9a-f]{8}-[0-9a-f]{3}$/);
  assert.equal(ledger(co), "30|30|0|0");
  const ids = sql("lp", `SELECT id FROM lc_proposals WHERE company_id='${co}' ORDER BY id`).split(/\r?\n/);
  assert.equal(ids.length, 30);
  const { page, errors, api } = await open("lp", "lp-" + co, "/integraciones/librecarga");
  const rows = page.locator("li[data-exception]");
  const idsOnPage = () => rows.evaluateAll((els) => els.map((el) => el.dataset.exception));
  const filter = (name, value) => page.getByRole("combobox", { name }).selectOption(value);
  const count = (n) => page.getByText(n + " de 30 casos", { exact: true }).waitFor();
  try {
    await button(page, "Excepciones").click();
    await count(30);
    await filter(/^Área/, "Tesorería");
    await count(0);
    await filter(/^Área/, "Contabilidad");
    await filter(/^Responsable/, "none");
    await count(30);
    const firstPage = await idsOnPage();
    assert.equal(firstPage.length, 25);
    await button(page, "Siguiente").click();
    await page.getByText("Página 2 de 2", { exact: true }).waitFor();
    assert.deepEqual([...firstPage, ...await idsOnPage()], ids);
    await filter(/^Responsable/, "mine");
    await count(0);
    await button(page, "Limpiar filtros").click();
    await count(30);

    const row = page.locator('li[data-exception="' + ids[0] + '"]');
    await button(row, "Gestionar caso").click();
    const source = new URL(await row.getByRole("link", { name: "Abrir en LibreCarga" }).getAttribute("href"));
    assert.equal(source.origin, url("lc"));
    assert.equal(source.searchParams.get("evento"), ids[0]);
    await row.getByLabel("Nota de seguimiento").fill(note);
    await button(row, "Tomar caso").click();
    await button(row, "Listo para comprobar").click();
    await button(row, "Reabrir").click();
    await button(row, "Iniciar").click();
    await button(row, "Listo para comprobar").click();
    await button(row, "Reabrir").waitFor();
    assert.equal(ledger(co), "30|30|0|0");

    await page.reload({ waitUntil: "domcontentloaded" });
    await button(page, "Excepciones").click();
    await filter(/^Responsable/, "mine");
    await filter(/^Seguimiento/, "ready");
    await count(1);
    await button(row, "Gestionar caso").click();
    await history(row);
    await button(row, "Revisar caso").click();
    await button(row, "Previsualizar contabilización").waitFor();
    await button(row, "Corregir equivalencia").click();
    assert.equal(await row.getByLabel("Clave de LibreCarga").inputValue(), "role:accrual_cost");
    await button(row, "Cerrar equivalencia").click();
    await filter(/^Responsable/, "none");
    await count(0);
    await filter(/^Seguimiento/, "open");
    await count(29);

    assert.equal(ledger(co), "30|30|0|0");
    assert.equal(api.filter(([, endpoint]) => endpoint.endsWith("/lc_exception_update")).length, 5);
    assert.equal(api.some(([, endpoint]) => /\/rpc\/lc_review(_batch)?$/.test(endpoint)), false);
    assert.deepEqual(errors, []);
    console.log("30 provisiones, 29 sin asignar, 1 lista para comprobar y 5 intervenciones sin contabilizar.");
  } catch (error) {
    console.error("Falló el seguimiento de excepciones en LibrePaq", errors);
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert.ok(process.argv.includes("--built"), "Usa --built para reutilizar el laboratorio compilado");
  await runLocal(check);
}
