// node e2e/ag06-payment/run.mjs
import assert from "node:assert/strict";
import { expect } from "@playwright/test";
import { prepararRevision } from "../fixtures/revisionBancaria.mjs";

const { browser, abrir } = await prepararRevision(import.meta.url, ["PagoHistorico.tsx", "pagoHistorico.ts", "ag06.ts"]);
try {
  for (const mcp of [false, true]) {
    const params = new URLSearchParams({ linea: crypto.randomUUID(), mes: "2026-08" });
    if (mcp) params.set("ag06", crypto.randomUUID());
    const { page, errores } = await abrir(params, mcp ? 375 : 1100);
    const boton = name => page.getByRole("button", { name, exact: true });
    if (!mcp) {
      await boton("Registrar pago histórico").click({ timeout: 8000 });
      await page.getByLabel("Folio interno de la factura").fill("FP-000121");
      await page.getByLabel("Importe del pago (USD)").fill("6403");
      await page.getByLabel("Tipo de cambio del pago").fill("16.9583");
      await page.getByLabel("Orden o soporte de la remesa").fill("Desglose de la orden SWIFT-QA");
      await page.getByLabel("Motivo de la corrección").fill("Pago de proveedor omitido");
      await boton("Revisar pago histórico").click();
    }
    const confirmar = boton("Confirmar registro y vínculo");
    await expect(confirmar).toBeDisabled();
    await expect(page.getByText(/El auxiliar quedará en negativo/)).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-acciones", "detalle");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
    await page.getByRole("checkbox", { name: /Verifiqué la orden/ }).click();
    await confirmar.click();
    await expect(page.getByText(mcp ? /Quedan USD 35,176.00/ : /Quedan USD 54,032.00/)).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-acciones", "detalle,aprobar");
    await expect(confirmar).toHaveCount(0);
    assert.deepEqual(errores, []);
    console.log("Pago histórico correcto · " + (mcp ? "MCP móvil" : "Manual escritorio"));
    await page.close();
  }
} finally {
  await browser.close();
}
