// node e2e/ag06-capture/run.mjs
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, expect } from "@playwright/test";
import { build } from "vite";

const local = fileURLToPath(new URL(".", import.meta.url));
const adaptadores = [
  "@/features/cxp", "@/features/cxp/services", "@/features/cxp/hooks", "./useFacturaProveedorMutations",
];
const stubs = [
  "@/hooks/shared", "@/hooks/shared/useOrgActiva", "@/lib/contexts/AuthContext", "@/lib/auth/authOperationScope",
  "@/features/embarques/services/costosConFactura", "@/features/catalogos/hooks/useTcDofPorFecha",
  "@/features/presupuesto/hooks", "@/features/proveedor/hooks", "@/features/anticipos-proveedor",
  "./SugerirEmbarqueBlock", "@/services/bitacora/registrar", "@/features/cxp/services/copiarArchivosEntrante",
  "@/lib/ui/appFeedback", "@/lib/observability/reportCaughtError", "./useFacturasEntrantes", "@/integrations/supabase/client",
];
const alias = (modulos, archivo) => modulos.map(m => ({
  find: new RegExp("^" + m.replaceAll(".", "\\.") + "$"), replacement: path.join(local, archivo),
}));
const { output } = await build({
  root: local, configFile: false, envDir: false, publicDir: false, logLevel: "error",
  css: { postcss: path.resolve(local, "../visual") },
  resolve: { alias: [
    ...alias(adaptadores, "adaptadores.ts"), ...alias(stubs, "fixture.ts"),
    { find: "@", replacement: path.resolve(local, "../../src") },
  ] },
  plugins: [{
    name: "aislar-captura", generateBundle() {
      const ids = [...this.getModuleIds()].map(id => id.replaceAll("\\", "/"));
      assert.deepEqual(ids.filter(id => id.endsWith("/src/integrations/supabase/client.ts")), []);
      for (const archivo of ["PropuestaFacturaBuzon.tsx", "DialogNuevaFacturaProveedor.tsx", "propuestaFacturaBuzon.ts",
        "proveedorFacturas.crud.ts", "ag06.ts", "useNuevaFacturaProveedorForm.submit.ts", "useCapturaEntranteWiring.ts"]) {
        assert.ok(ids.some(id => id.endsWith("/" + archivo)), archivo);
      }
    },
  }],
  build: { write: false, sourcemap: false },
});

const recursos = new Map(output.map(f => ["/" + f.fileName, f.type === "asset" ? f.source : f.code]));
const origen = "http://127.0.0.1:8993";
const browser = await chromium.launch();
const correcto = "detalle,validar,detalle,alta,partidas,marcar,copiar,aprobar";
async function probar(caso, width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "block" });
  const errores = [];
  page.on("pageerror", e => errores.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const html = url.pathname === "/compras/buzon";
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
  page.setDefaultTimeout(6000);
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const acciones = lista => expect(page.locator("body")).toHaveAttribute("data-acciones", lista);
  const ancho = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
  try {
    await page.goto(origen + "/compras/buzon?" + new URLSearchParams({ ag06: crypto.randomUUID(), caso }));
    await acciones("detalle");
    if (caso === "rechazar") {
      await click("Rechazar propuesta");
      await page.getByRole("alertdialog").getByRole("button", { name: "Rechazar propuesta" }).click();
      await acciones("detalle,rechazar");
      await expect(page.getByText(/captura · rechazada/)).toBeVisible();
      return;
    }
    await click("Revisar captura");
    await acciones("detalle,validar");
    if (caso === "duplicado") {
      await expect(page.getByText("Ver FP-EJEMPLO")).toHaveAttribute("href", "/compras/facturas/f-dupe");
      await expect(page.getByText("Ver expediente EXP-001")).toBeVisible();
    }
    await ancho();
    await click("Continuar");
    const values = await page.locator("input").evaluateAll(xs => xs.map(x => x.value));
    for (const valor of ["DN-FICTICIA", "02/07/2026", "17.5432", "483.75"]) assert.ok(values.includes(valor));
    await ancho();
    await click("Continuar");
    await expect(page.getByRole("button", { name: "Autorizar captura" })).toBeVisible();
    await ancho();
    await acciones("detalle,validar");
    await click("Autorizar captura");
    if (caso === "otro-proveedor") {
      await expect(page.locator("body")).toHaveAttribute("data-error", "No se pueden vincular los costos");
      await acciones("detalle,validar");
      return;
    }
    if (caso === "duplicado" || caso === "vencida") {
      const mensaje = caso === "duplicado" ? "Factura duplicada" : "No se pudo capturar la factura";
      await expect(page.locator("body")).toHaveAttribute("data-error", mensaje);
      await acciones(caso === "duplicado" ? "detalle,validar" : "detalle,validar,detalle");
      return;
    }
    await expect(page.getByText("Ver factura capturada")).toBeVisible();
    if (caso === "reintento") await click("Registrar acuse");
    await expect(page.getByText("Propuesta MCP de captura · registrada")).toBeVisible();
    await acciones(caso === "reintento" ? correcto + ",aprobar" : correcto);
  } finally {
    await page.close();
    assert.deepEqual(errores, []);
  }
}

try {
  for (const caso of ["alta", "reintento", "duplicado", "vencida", "otro-proveedor", "rechazar"]) {
    const ancho = caso === "alta" ? 1280 : 390;
    await probar(caso, ancho);
    console.log("Captura de proveedor · " + caso + " · " + ancho + " px");
  }
} finally {
  await browser.close();
}
