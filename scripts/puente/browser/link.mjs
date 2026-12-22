import assert from "node:assert/strict";
import { runLocal } from "./driver.mjs";
import { fixture } from "../local-fixtures.mjs";
import { sql } from "../local-docker.mjs";
const button = (page, name) => page.getByRole("button", { name, exact: true });
const tab = "/ajustes?tab=integraciones", path = "/integraciones/librecarga";
const state = () => sql("lc", "SELECT state FROM lp_connections WHERE org='" + fixture.otherOrg + "'");
await runLocal(async (open) => {
  const lp = await open("lp", "lp-owner-b", tab);
  const lc = await open("lc", "lc-admin-b", "/contabilidad/librepaq");
  const a = lp.page, b = lc.page;
  const disable = async () => {
    await button(a, "Desactivar LibreCarga").click();
    await button(a, "Desactivar y desvincular").click();
    await button(a, "Activar LibreCarga").waitFor();
  };
  try {
    await button(a, "Activar LibreCarga").waitFor();
    assert.equal(await a.locator('a[href*="/integraciones/librecarga"]').count(), 0);
    await button(b, "Vincular empresa").waitFor();
    await button(a, "Activar LibreCarga").click();
    await button(a, "Desactivar LibreCarga").waitFor();
    await a.getByText("LibreCarga", { exact: true }).first().waitFor();
    await lp.go(path);
    await button(a, "Configuración").click();
    await button(a, "Generar código de vinculación").click();
    const code = await a.locator("code.select-all").innerText();
    assert.match(code, /^[a-f0-9]{32}$/);
    await b.getByLabel("Código temporal de LibrePaq").fill(code);
    // La segunda empresa ya tuvo un vínculo. Al reconectar se conserva el corte original.
    const cutoff = b.getByLabel("Fecha de inicio de la integración");
    assert.equal(await cutoff.inputValue(), "2026-11-01");
    assert.equal(await cutoff.isEditable(), true);
    assert.equal(await cutoff.getAttribute("max"), "2026-11-01");
    await button(b, "Vincular empresa").click();
    await button(b, "Activar sincronización").waitFor();
    assert.equal(state(), "paused");
    assert.equal(await button(b, "Sincronizar ahora").isDisabled(), true);
    await button(b, "Activar sincronización").click();
    await button(b, "Pausar").waitFor();
    assert.equal(state(), "active");
    console.log("Vinculación con código temporal, pausa inicial y activación reales");
    await a.bringToFront();
    const updated = await a.getByText(/Conectada · RFC/).waitFor({ timeout: 9000 }).then(
      () => true,
      () => false,
    );
    const codeHidden = await a.locator("code.select-all").count() === 0;
    console.log("Estado actualizado en LibrePaq", updated, "Código consumido oculto", codeHidden);
    await button(b, "Pausar").click();
    await button(b, "Activar sincronización").click();
    await button(b, "Pausar").waitFor();
    await a.bringToFront();
    await button(a, "Bandeja").click();
    await Promise.all([
      a.waitForResponse((r) => r.url().includes("/lc_links?")),
      button(a, "Actualizar").click(),
    ]);
    await button(a, "Configuración").click();
    await a.getByText(/Conectada · RFC/).waitFor();
    await lp.go(tab);
    await disable();
    await lp.go(path);
    await a.getByText("Esta integración no está disponible para la empresa seleccionada.").waitFor();
    assert.equal(sql("lp", "SELECT active FROM lc_links WHERE company_id='pc_empresa_b'"), "f");
    const [result] = await Promise.all([
      b.waitForResponse((r) =>
        r.url().endsWith("librepaq-sync") && r.request().postDataJSON().action === "sync"
      ),
      button(b, "Sincronizar ahora").click(),
    ]);
    assert.equal(result.status(), 409);
    assert.equal(state(), "revoked");
    assert.equal(
      sql("lc", `SELECT actor IS NULL AND reason='Revocación remota desde LibrePaq'
        FROM lp_history WHERE org='${fixture.otherOrg}' AND action='revoked' ORDER BY id DESC LIMIT 1`),
      "t",
      "La desactivación en LibrePaq no se atribuye al administrador local",
    );
    await b.getByText(/revocó la conexión/).waitFor();
    console.log(
      "Estado después de revocar",
      state(),
      "Vincular visible:",
      await button(b, "Vincular empresa").isVisible(),
    );
    await button(b, "Vincular empresa").waitFor({ timeout: 4500 });
    assert.equal(await button(b, "Sincronizar ahora").count(), 0);
    assert.equal(sql("lp", "SELECT active FROM lc_links WHERE company_id='pc_empresa_a'"), "t");
    console.log("Revocación de B verificada. A continúa activa.");
    assert.ok(updated && codeHidden, "LibrePaq debe reflejar el vínculo y ocultar el código ya consumido");
    assert.deepEqual(lp.errors, []);
    assert.deepEqual(lc.errors, []);
  } catch (e) {
    console.log("Errores", lp.issues, lc.issues, lp.errors, lc.errors);
    for (const page of [a, b]) {
      console.log((await page.locator("body").innerText()).replace(/[a-f0-9]{32}/gi, "***").slice(-480));
    }
    throw e;
  }
});
