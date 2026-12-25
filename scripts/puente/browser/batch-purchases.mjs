/** Run after local-batch-purchases.mjs. Synthetic XML only. */
import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { sql } from "../local-docker.mjs";
import { checkBatchAcknowledgements } from "../local-review-pair.mjs";

await runLocal(async (open) => {
  const company = sql(
    "lc",
    `SELECT c.company FROM lp_connections c WHERE c.state='paused'
    AND c.company LIKE 'batch_%' AND EXISTS
    (SELECT FROM lp_outbox b WHERE b.org=c.org AND b.kind='purchase') ORDER BY c.modified_at DESC LIMIT 1`,
  );
  assert.match(company, /^batch_[0-9a-f]{8}-[0-9a-f]{3}$/);
  const event = sql(
    "lp",
    `SELECT id FROM lc_proposals WHERE company_id='${company}' AND data->>'reference'='TEST1'`,
  );
  assert.match(event, /^[0-9a-f-]{36}$/);
  const ledger = () =>
    sql(
      "lp",
      `SELECT count(distinct p.id),count(m.id),sum(m.cargo)::float,sum(m.abono)::float
    FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id WHERE p.company_id='${company}'`,
    );
  const { page, errors, issues } = await open("lp", "lp-" + company, "/integraciones/librecarga");
  const click = (name) => page.getByRole("button", { name, exact: true }).click();
  const status = () =>
    sql("lp", `SELECT status FROM lc_proposals WHERE company_id='${company}' AND id='${event}'`);
  const stored = () =>
    sql("lp", `SELECT id FROM lc_classification_rules WHERE company_id='${company}' AND active`);
  try {
    if (status() === "pending") {
      await page.locator("#lc-review-" + event).click();
      await click("Previsualizar contabilización");
      await click("Aprobar propuesta");
      await page.getByRole("button", { name: "Cerrar detalle" }).waitFor({ state: "hidden" });
    }
    assert.equal(status(), "approved");
    assert.equal(ledger(), "1|3|116|116");
    await page.locator('select:has(option[value="approved"])').selectOption("approved");
    await page.locator("#lc-review-" + event).click();
    await click("Recordar clasificación");
    if (!stored()) {
      await page.getByLabel("Clasificar como").selectOption("flete_maritimo");
      await click("Guardar regla para próximas compras");
      await page.getByText(/Regla guardada/).waitFor();
      await click("Ocultar clasificación");
      await click("Recordar clasificación");
    }
    await page.getByText(/ya tiene una regla activa/).waitFor();
    const rule = stored();
    assert.match(rule, /^[0-9a-f-]{36}$/);
    assert.equal(ledger(), "1|3|116|116");
    // El valor por defecto cambia. Sólo la regla explícita conserva la cuenta autorizada.
    sql(
      "lp",
      `UPDATE lc_mappings SET account_id='${company}_g' WHERE company_id='${company}' AND key='role:cost'`,
    );
    await click("Cerrar detalle");
    await click("Por causa");
    await page.locator('li[data-cause="manual:purchase"]').getByRole("button", { name: "Ver afectados" })
      .click();
    await click("Seleccionar lote");
    const boxes = page.locator('li[data-event] input[type="checkbox"]');
    assert.equal(await boxes.count(), 2);
    for (const box of await boxes.all()) await box.check();
    await click("Previsualizar lote");
    const dialog = page.getByRole("alertdialog");
    await dialog.waitFor();
    const list = dialog.getByRole("list", { name: "Pólizas del lote" });
    assert.equal(await list.locator(":scope > li").count(), 2);
    for (const item of await list.locator(":scope > li").all()) {
      const text = await item.innerText();
      assert.ok(text.includes(rule));
      assert.ok(text.includes("501-01-001") && !text.includes("601-01-003"));
    }
    assert.equal(ledger(), "1|3|116|116");
    await dialog.getByRole("checkbox", { name: /Revisé todas las partidas/ }).check();
    await click("Aprobar lote");
    await page.getByText(/Lote aprobado/).first().waitFor();
    assert.equal(ledger(), "3|9|696|696");
    assert.equal(
      sql(
        "lp",
        `SELECT count(distinct poliza_id) FROM lc_proposals WHERE company_id='${company}'
      AND reviewed_by IS NOT NULL AND status='approved'`,
      ),
      "3",
    );
    assert.equal(sql("lp", `SELECT count(*) FROM lc_batch_receipts WHERE company_id='${company}'`), "1");
    assert.equal(
      sql(
        "lp",
        `SELECT sum(m.cargo)::float FROM polizas p JOIN poliza_movements m ON m.poliza_id=p.id
      WHERE p.company_id='${company}' AND m.account_code='119-01-001'`,
      ),
      "96",
    );
    await checkBatchAcknowledgements(company);
    assert.equal(ledger(), "3|9|696|696");
    assert.deepEqual(errors, []);
    console.log(
      "Regla explícita reutilizada en dos compras PPD. Tres pólizas, nueve partidas, IVA 96 y balance 696 por lado.",
    );
  } catch (err) {
    console.error("Compra y lote", errors, issues, await page.getByRole("alert").allInnerTexts());
    throw err;
  }
});
