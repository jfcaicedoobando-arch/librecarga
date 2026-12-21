import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { runLocal } from "./driver.mjs";
import { out } from "./apps.mjs";
import { invoice, sha } from "./invoice.mjs";
import { sql } from "../local-docker.mjs";
import { treasuryChecks } from "../local-capabilities.mjs";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const sync = async (page) => {
  const [response] = await Promise.all([
    page.waitForResponse((r) =>
      r.url().endsWith("/functions/v1/librepaq-sync") && r.request().postDataJSON()?.action === "sync"
    ),
    button(page, "Sincronizar ahora").click(),
  ]);
  assert.equal(response.status(), 200);
  const data = await response.json();
  assert.equal(data.failed, 0);
  assert.ok(Number.isInteger(data.delivered) && data.delivered >= 0);
  const message = data.delivered === 0
    ? "Sin envíos nuevos en este intento."
    : data.delivered + " entregados y 0 con incidencias en este intento.";
  await page.getByRole("status").filter({ hasText: message }).waitFor();
};
await runLocal(async (open) => {
  const lc = await open("lc", "lc-admin", "/contabilidad/librepaq");
  const lp = await open("lp", "lp-contador", "/integraciones/librecarga");
  const page = lp.page;
  try {
    await button(lc.page, "Sincronizar ahora").waitFor();
    await button(page, "Actualizar").waitFor();
    const { id, folio, hash, attach } = await invoice(lc.page);
    console.log("Factura en LibreCarga", folio);
    const proposal = () =>
      sql("lp", "SELECT status FROM lc_proposals WHERE source='" + id + "' ORDER BY version DESC LIMIT 1");
    const count = () => sql("lp", "SELECT count(*) FROM polizas WHERE company_id='pc_empresa_a'");
    const before = Number(count());
    await sync(lc.page);
    assert.equal(proposal(), "blocked");
    assert.equal(Number(count()), before);
    await button(page, "Actualizar").click();
    const row = (status) => page.getByRole("row").filter({ hasText: folio }).filter({ hasText: status });
    await row("Bloqueada").getByRole("button").click();
    await page.getByText(/Pendiente de respaldo/).first().waitFor();
    assert.equal(await button(page, "Previsualizar contabilización").isDisabled(), true);
    await button(page, "Cerrar detalle").click();
    console.log("Sin PDF, bloqueada sin asiento");
    await attach();
    await sync(lc.page);
    assert.equal(proposal(), "pending");
    await button(page, "Actualizar").click();
    await row("Pendiente").getByRole("button").click();
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      button(page, "Descargar PDF original").click(),
    ]);
    assert.equal(sha(fs.readFileSync(await download.path())), hash);
    console.log("PDF idéntico al original");
    await page.getByLabel("Proveedor extranjero del catálogo").selectOption("pc_proveedor_ext827");
    const checked = page.getByLabel("Cotejé el proveedor, folio, fecha, moneda e importe con el PDF original");
    if (treasuryChecks) {
      assert.equal(await button(page, "Previsualizar contabilización").isDisabled(), true);
      await checked.check();
      await checked.uncheck();
      assert.equal(await button(page, "Previsualizar contabilización").isDisabled(), true);
      await checked.check();
    } else {
      assert.equal(await checked.count(), 0);
    }
    await button(page, "Previsualizar contabilización").click();
    await button(page, "Aprobar propuesta").waitFor();
    assert.equal(Number(count()), before);
    const note = page.getByLabel("Motivo del rechazo");
    await note.fill("Borrador aislado, sin decisión");
    await button(page, "Rentabilidad").click();
    await page.getByText("Rentabilidad por embarque", { exact: true }).waitFor();
    assert.equal(await button(page, "Aprobar propuesta").count(), 0);
    await button(page, "Bandeja").click();
    await note.waitFor();
    assert.equal(await note.inputValue(), "Borrador aislado, sin decisión");
    assert.equal(await page.getByLabel("Proveedor extranjero del catálogo").inputValue(), "pc_proveedor_ext827");
    assert.equal(await button(page, "Aprobar propuesta").count(), 0, "El cálculo anterior perdió vigencia");
    assert.equal(Number(count()), before);
    await note.fill("");
    await button(page, "Previsualizar contabilización").click();
    await button(page, "Aprobar propuesta").waitFor();
    await button(page, "Aprobar propuesta").scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(out, "propuesta.png") });
    await button(page, "Aprobar propuesta").click();
    await row("Aprobada").waitFor();
    assert.equal(proposal(), "approved");
    await sync(lc.page);
    await sync(lc.page);
    assert.equal(Number(count()), before + 1);
    assert.equal(
      sql("lc", "SELECT status FROM lp_outbox WHERE source='" + id + "' ORDER BY version DESC LIMIT 1"),
      "approved",
    );
    const entries = sql(
      "lp",
      `SELECT count(*)||'|'||sum(m.cargo)::numeric(12,2)||'|'||sum(m.abono)::numeric(12,2)
       FROM poliza_movements m JOIN lc_proposals p ON p.poliza_id=m.poliza_id WHERE p.source='${id}' AND p.status='approved'`,
    );
    assert.equal(entries, "2|2283.83|2283.83");
    assert.equal(
      sql(
        "lp",
        "SELECT count(*) FROM cfdi_documents WHERE company_id='pc_empresa_a' AND folio='" + folio +
          "' AND is_foreign_no_cfdi AND COALESCE(xml_raw,'')='' AND poliza_id IS NOT NULL",
      ),
      "1",
    );
    for (const app of [lc, lp]) {
      assert.deepEqual(app.errors, []);
      assert.deepEqual(app.issues.filter(([p]) => /lc_|librepaq-sync|lc-|storage/.test(p)), []);
    }
    console.log("Aprobación, acuse y reintentos. Sin XML, una póliza", entries);
  } catch (e) {
    console.log("Incidencias", lc.issues, lp.issues, lc.errors, lp.errors);
    console.log("Vista final:", (await page.locator("body").innerText()).slice(-670));
    throw e;
  }
});
