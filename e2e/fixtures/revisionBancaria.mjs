// Banco simulado en memoria. La compilación falla si incorpora clientes de red.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "vite";

const adaptadores = [
  "@/hooks/shared/usePermissions", "@/lib/auth/authOperationScope", "@/lib/ui/appFeedback", "@/integrations/supabase/client",
  "../hooks/useExpedienteCobro", "./HistorialBancario", "./ControlBanco", "./RevertirVinculo", "./CorregirLoteCobro", "./DistribuirEvidencia",
];
const origen = "http://127.0.0.1:8991";

export async function prepararRevision(url, archivos, { probarReparto = false } = {}) {
  const local = fileURLToPath(new URL(".", url));
  const src = path.resolve(local, "../../src");
  const entradas = probarReparto ? adaptadores.filter(nombre =>
    !["./DistribuirEvidencia", "../hooks/useExpedienteCobro"].includes(nombre)) : adaptadores;
  const catalogos = probarReparto ? path.join(local, "fixture.ts") : path.resolve(local, "../ag19/sinAcceso.ts");
  const { output } = await build({
    root: local, configFile: false, envDir: false, publicDir: false, logLevel: "warn",
    css: { postcss: path.resolve(local, "../visual") },
    resolve: { alias: [
      ...entradas.map(find => ({ find, replacement: path.join(local, "fixture.ts") })),
      ...["@/lib/contexts/OrganizationContext", "@/features/cliente/hooks/useClienteDocumentos", "@/features/cliente/hooks"].map(find => ({ find, replacement: catalogos })),
      ...(probarReparto ? [{ find: "../services/libroPagos", replacement: path.join(local, "fixture.ts") }] : []),
      { find: "@", replacement: src },
    ] },
    plugins: [{
      name: "bloquear-clientes", generateBundle() {
        const modulos = [...this.getModuleIds()].map(id => id.replaceAll("\\", "/"));
        // El perfil de la sesión usa el catálogo de roles del archivo de tipos generado.
        const tipos = path.join(src, "integrations/supabase/types.ts").replaceAll("\\", "/");
        assert.deepEqual(modulos.filter(id => id !== tipos && /\/src\/integrations\/|\/@supabase\/|\/@sentry\//.test(id)), []);
        for (const archivo of ["RevisarEvidencia.tsx", ...archivos]) {
          assert.ok(modulos.some(id => id.endsWith("/" + archivo)), archivo);
        }
      },
    }],
    build: { write: false, sourcemap: false },
  });
  const recursos = new Map(output.map(f => ["/" + f.fileName, f.type === "asset" ? f.source : f.code]));
  const browser = await chromium.launch();
  async function abrir(params, width) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, serviceWorkers: "block" });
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
    page.setDefaultTimeout(8000);
    await page.goto(origen + "/tesoreria/conciliacion?" + params);
    return { page, errores };
  }
  return { browser, abrir };
}
