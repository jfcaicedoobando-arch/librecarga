// node e2e/ag06-assign/run.mjs
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { build } from "vite";

const local = fileURLToPath(new URL(".", import.meta.url));
const src = path.resolve(local, "../../src");
const adaptadores = [
  "@/hooks/shared/useOrgFilter", "@/lib/contexts/AuthContext", "@/lib/auth/authOperationScope",
  "@/lib/contexts/BreadcrumbContext", "@/lib/errors", "@/services/conciliacion2027",
  "@/features/contabilidad", "@/components/shared/PageContainer", "@/components/shared/skeletons",
  "@/components/shared/DetailNotFound", "@/components/empty/ErrorStateInline",
  "@/features/cxp/hooks/useFacturaProveedor", "@/features/cxp/hooks/useSodAprobacion",
  "@/features/cxp/hooks/useCancelarFacturaProveedor", "@/features/cxp/hooks/useCerrarFacturaSinPago",
  "./usePagosProveedor", "./useConceptosCostoAbiertos",
  "@/features/cxp/components/DialogDetallePagosProveedor.actionbar", "@/features/cxp/components/DialogDetallePagosProveedor.flags",
  "@/features/cxp/components/HistorialFacturaSection", "@/features/cxp/components/detalle/FacturaProveedorTabs",
  "@/features/cxp/components/detalle/FacturaProveedorDialogs", /^@\/features\/cxp\/hooks$/, /^@\/hooks\/shared$/,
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
      for (const archivo of ["FacturaProveedorDetalle.tsx", "FacturaProveedorHeader.tsx", "ReasignarFactura.tsx", "useReasignacionFactura.ts", "reasignarFactura.ts", "ag06.ts"]) {
        assert.ok(modulos.some(id => id.endsWith("/" + archivo)), archivo);
      }
    },
  }],
  build: { write: false, sourcemap: false },
});
const recursos = new Map(output.map(f => ["/" + f.fileName, f.type === "asset" ? f.source : f.code]));
const origen = "http://127.0.0.1:8992";
const browser = await chromium.launch();
try {
  for (const escenario of ["mcp", "rechazar", "manual", "reintentar", "obsoleta", "sin-permiso", "pago-real"]) {
    const mcp = !["manual", "reintentar", "pago-real"].includes(escenario);
    const movil = escenario === "manual" || escenario === "mcp";
    const ruta = "/compras/facturas/b00ba064-1904-44ab-9d31-317f4a2aead2";
    const page = await browser.newPage({ viewport: { width: movil ? 375 : 1100, height: 840 }, serviceWorkers: "block" });
    const errores = [];
    page.on("pageerror", e => errores.push(e.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      const html = url.pathname === ruta;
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
    const params = new URLSearchParams({ escenario });
    if (mcp) params.set("ag06", "b00ba064-1904-44ab-9d31-317f4a2aead1");
    await page.goto(origen + ruta + "?" + params);
    const llamadas = async () => JSON.parse(await page.locator("body").getAttribute("data-llamadas") ?? "[]");
    const boton = name => page.getByRole("button", { name, exact: true });
    const revisar = page.getByRole("checkbox", { name: "Verifiqué el documento, el embarque y el costo de destino." });
    const enviar = boton("Reasignar y aprobar factura");
    if (["sin-permiso", "pago-real"].includes(escenario)) {
      await expect(page.getByText("FP-090095").first()).toBeVisible();
      await expect(enviar).toHaveCount(0);
      await expect(boton("Reasignar embarque")).toHaveCount(0);
      assert.deepEqual(await llamadas(), []);
    } else if (escenario === "obsoleta") {
      await expect(page.getByText(/Propuesta desactualizada/)).toBeVisible();
      await expect(enviar).toHaveCount(0);
      assert.equal((await llamadas()).length, 1);
    } else if (escenario === "rechazar") {
      await boton("Rechazar propuesta").click();
      await expect(page.getByText(/Propuesta rechazada/)).toBeVisible();
      assert.equal((await llamadas())[1].args.p_accion, "rechazar");
    } else {
      const motivo = "Constancia del proveedor y BL master coinciden con el embarque de destino.";
      if (!mcp) {
        await boton("Reasignar embarque").click();
        await page.getByRole("combobox", { name: "Costo de destino" }).click();
        await expect(page.getByText(/NO MOSTRAR/)).toHaveCount(0);
        await page.getByRole("option", { name: /ELIMP90263/ }).click();
        await revisar.click();
        await expect(enviar).toBeDisabled();
        await page.getByLabel(/Motivo de la reasignación/).fill(motivo);
      }
      await expect(enviar).toBeDisabled();
      await expect(page.getByText(/mismo BL house/)).toBeVisible();
      await expect(page.getByText(/El ajuste se conserva/)).toBeVisible();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
      assert.equal((await llamadas()).length, 1);
      await revisar.click();
      await enviar.click();
      if (escenario === "reintentar") {
        await expect(page.getByRole("alert")).toBeVisible();
        await enviar.click();
      }
      await expect(page.getByText(/Factura reasignada y aprobada/)).toBeVisible();
      const recibidas = await llamadas();
      assert.equal(recibidas.length, escenario === "reintentar" ? 3 : 2);
      const [vista, decision] = recibidas;
      if (mcp) {
        assert.equal(vista.args.p_accion, "detalle");
        assert.equal(decision.name, "ag06_propuesta");
        assert.equal(decision.args.p_version, "e".repeat(64));
        assert.equal(decision.args.p_accion, "aprobar");
      } else {
        assert.equal(vista.args.p_version, null);
        assert.equal(decision.name, "ag06_reasignar");
        assert.equal(decision.args.p_version, "f".repeat(64));
        assert.equal(decision.args.p_motivo, motivo);
        assert.equal(decision.args.p_costo, "b00ba064-1904-44ab-9d31-317f4a2aead6");
        assert.ok(decision.args.p_intento);
        if (escenario === "reintentar") assert.deepEqual(decision, recibidas[2]);
      }
    }
    assert.deepEqual(errores, []);
    console.log("Reasignación correcta · " + escenario);
    await page.close();
  }
} finally {
  await browser.close();
}
