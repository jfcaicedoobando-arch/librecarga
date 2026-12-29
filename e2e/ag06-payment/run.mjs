// node e2e/ag06-payment/run.mjs
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { build } from "vite";

const local = fileURLToPath(new URL(".", import.meta.url));
const src = path.resolve(local, "../../src");
const adaptadores = [
  "@/hooks/shared/usePermissions", "@/lib/auth/authOperationScope", "@/lib/ui/appFeedback", "@/integrations/supabase/client",
  "../hooks/useExpedienteCobro", "./HistorialBancario", "./ControlBanco", "./RevertirVinculo", "./CorregirLoteCobro", "./DistribuirEvidencia",
];
const { output } = await build({
  root: local, configFile: false, envDir: false, publicDir: false, logLevel: "warn",
  css: { postcss: path.resolve(local, "../visual") },
  resolve: { alias: [
    ...adaptadores.map(find => ({ find, replacement: path.join(local, "fixture.ts") })),
    { find: "@", replacement: src },
  ] },
  plugins: [{
    name: "bloquear-clientes", generateBundle() {
      const modulos = [...this.getModuleIds()].map(id => id.replaceAll("\\", "/"));
      assert.deepEqual(modulos.filter(id => /\/src\/integrations\/|\/@supabase\/|\/@sentry\//.test(id)), []);
      for (const archivo of ["RevisarEvidencia.tsx", "PagoHistorico.tsx", "pagoHistorico.ts", "ag06.ts"]) {
        assert.ok(modulos.some(id => id.endsWith("/" + archivo)), archivo);
      }
    },
  }],
  build: { write: false, sourcemap: false },
});
const recursos = new Map(output.map(f => ["/" + f.fileName, f.type === "asset" ? f.source : f.code]));
const origen = "http://127.0.0.1:8991";
const browser = await chromium.launch();
try {
  for (const mcp of [false, true]) {
    const page = await browser.newPage({ viewport: { width: mcp ? 375 : 1100, height: 840 }, serviceWorkers: "block" });
    const errores = [];
    page.on("pageerror", e => errores.push(e.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const html = url.pathname === "/tesoreria/conciliacion";
      const body = recursos.get(html ? "/index.html" : url.pathname);
      if (!body || url.origin !== origen || route.request().method() !== "GET") {
        errores.push("Petición fuera del ensayo " + url.pathname);
        return route.abort();
      }
      return route.fulfill({
        contentType: html ? "text/html" : url.pathname.endsWith(".css") ? "text/css" : "text/javascript", body,
        headers: { "Content-Security-Policy": "default-src 'self'; connect-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" },
      });
    });
    const params = new URLSearchParams({ linea: crypto.randomUUID(), mes: "2026-08" });
    if (mcp) params.set("ag06", crypto.randomUUID());
    await page.goto(origen + "/tesoreria/conciliacion?" + params);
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
