import assert from "node:assert/strict";
import { chromium } from "playwright";
import path from "node:path";
import { serve, url } from "../browser/apps.mjs";

const rutas = { lc: [/^\/cotizaciones\/[0-9a-f-]{36}$/, /^\/costeo\/tarifas$/, /^\/embarques\/[0-9a-f-]{36}$/, /^\/tesoreria\/conciliacion$/, /^\/compras\/buzon$/, /^\/facturacion\/[0-9a-f-]{36}$/, /^\/tesoreria\/cuentas$/, /^\/configuracion\/integraciones\/mcp$/], lp: [] };

export async function abrirNavegador(ctx) {
  const app = await serve("lc");
  ctx.terminar.push(app);
  const browser = await chromium.launch({ headless: true, args: [
    "--disable-background-networking", "--disable-component-update", "--disable-sync",
    "--host-resolver-rules=MAP lc.localhost 127.0.0.1, MAP lp.localhost 127.0.0.1, MAP * ~NOTFOUND",
  ] });
  ctx.terminar.push(() => browser.close());
  ctx.informe.capturas = [];
  ctx.informe.chromium = browser.version();
  return async function visitar(usuario, destino, ancho, nombre, accion, key = "lc") {
    const origin = url(key);
    const target = new URL(destino);
    assert.equal(target.origin, origin);
    assert(!target.username && !target.password);
    assert(rutas[key].some(r => r.test(target.pathname)), "Enlace no permitido " + target.pathname);
    assert.match(nombre, /^[a-zA-Z0-9-]+$/);
    const context = await browser.newContext({
      serviceWorkers: "block", timezoneId: "America/Mexico_City", locale: "es-MX", colorScheme: "light",
      reducedMotion: "reduce", viewport: { width: ancho, height: ancho < 600 ? 820 : 960 },
      storageState: { cookies: [], origins: [{ origin, localStorage: [
        { name: "sb-" + key + "-auth-token", value: JSON.stringify(usuario.sesion) },
      ] }] },
    });
    const red = ctx.informe.red;
    // El ERP solicita la ficha contable de origen por POST aunque sea de lectura.
    // Resolver exclusivamente esa consulta con el RPC local. No hay función de sincronización en este perfil.
    async function fichaLocal(r) {
      const body = r.request().postDataJSON();
      const ruta = { sale:"/facturacion/", purchase:"/compras/facturas/", shipment:"/embarques/" };
      if(key!=="lc" || usuario.rol!=="admin_org" || !["sale","purchase","shipment"].includes(body?.action)
        || body.org!==usuario.org || !/^[a-f0-9-]{36}$/.test(body.id) || target.pathname!==ruta[body.action]+body.id
        || Object.keys(body).sort().join(",")!=="action,id,org") return false;
      const db = ctx.verificar.db.lc;
      const [{datos}] = await db`SELECT public.lp_origin_inspection(${body.org},${body.action},${body.id}) datos`;
      red.inspeccionesOrigen = (red.inspeccionesOrigen ?? 0)+1;
      await r.fulfill({json:datos});
      return true;
    }
    await context.route("**/*", async r => {
      const u = new URL(r.request().url());
      if (u.origin !== origin) red.externa++;
      else if (/^\/functions\/v1\/facturapi/.test(u.pathname)) red.pac++;
      else if (/^\/functions\/v1\/.*(correo|email|mail)/.test(u.pathname)) red.correo++;
      else if (u.pathname==="/functions/v1/librepaq-sync" && r.request().method()==="POST" && await fichaLocal(r)) return;
      else if (/^\/functions\/v1\/(librepaq-sync|librecarga)(\/|$)/.test(u.pathname) && r.request().method() !== "GET") red.puente++;
      else return r.continue();
      await r.abort();
    });
    await context.routeWebSocket("**/*", socket => {
      if (new URL(socket.url()).host !== target.host) red.externa++;
      socket.close();
    });
    const page = await context.newPage(), errores = [], rechazos = [];
    page.on("pageerror", e => errores.push(e.name));
    page.on("response", r => {
      if (r.status() >= 400) rechazos.push([r.status(), new URL(r.url()).pathname]);
    });
    page.setDefaultTimeout(25000);
    const archivo = ctx.caso + "-" + nombre + "-" + ancho + ".png";
    try {
      await page.goto(target.href, { waitUntil: "domcontentloaded", timeout: 45000 });
      await accion(page);
      assert.equal(new URL(page.url()).origin, origin);
      assert.deepEqual(errores, []);
      const previstos = ctx.caso === "B02" && nombre === "permisos" ? [[400, "/rest/v1/rpc/mcp_erp"]] : [];
      assert.deepEqual(rechazos, previstos, "El ERP debe completar la ruta sin errores HTTP inesperados");
      await page.screenshot({ path: path.join(ctx.carpeta, archivo), fullPage: false });
      ctx.informe.capturas.push({ caso: ctx.caso, archivo, ruta: target.pathname, ancho, empresa: usuario.empresa, rol: usuario.rol });
      return archivo;
    } catch (e) {
      await page.screenshot({ path: path.join(ctx.carpeta,"fallo-" + archivo) }).catch(() => {});
      console.log("Navegación", new URL(page.url()).pathname, (await page.locator("body").innerText()).slice(-320));
      throw e;
    } finally {
      await context.close();
    }
  };
}

export async function cotejarCuenta(ctx, persona, cuenta, ajena, ancho) {
  return await ctx.visitar(persona, url("lc") + "/tesoreria/cuentas", ancho, "cuenta-" + persona.empresa, async page => {
    const numero = "123456" + cuenta.ultimos;
    await page.getByText(numero, { exact: true }).first().waitFor({ state: "visible" });
    const texto = await page.locator("body").innerText();
    assert(texto.includes(cuenta.moneda) && texto.includes("F-990"));
    assert(!texto.includes(ajena));
    const link = page.getByRole("link", { name:/Ver conciliación de F-990/ }).first();
    await link.waitFor({ state: "visible" });
    const href = new URL(await link.getAttribute("href"), url("lc"));
    assert.equal(href.searchParams.get("cuenta"), cuenta.id);
    assert.equal(await page.locator('a[href*="dato.example.invalid"]').count(), 0);
  });
}

export async function verificarPermiso(ctx, modular) {
  return ctx.visitar(ctx.admin, url("lc") + "/configuracion/integraciones/mcp", 1280, "permisos", async page => {
    const revisar = page.getByRole("button", { name: "Revisar permisos de lectura" });
    const seccion = page.getByRole("group", { name: new RegExp(modular.id.slice(0,8)) });
    const cuenta = seccion.getByRole("checkbox", { name: "Cuentas enmascaradas" });
    const guardar = seccion.getByRole("button", { name: "Guardar permisos de lectura" });
    await revisar.click();
    await cuenta.check();
    // Otra sesión del ERP confirma el mismo estado y cambia la versión observada.
    await modular.habilitar([]);
    const [rechazo] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === "/rest/v1/rpc/mcp_erp" && r.request().method() === "POST"),
      guardar.click(),
    ]);
    assert.equal(rechazo.status(), 400);
    assert.equal((await rechazo.json()).message, "MCP_VERSION");
    await page.getByText(/No se pudieron confirmar los permisos/).waitFor();
    assert.deepEqual(await modular.listar(), []);
    await revisar.click();
    await cuenta.check();
    await guardar.click();
    await page.getByText("Permisos de lectura actualizados.").waitFor();
    assert(await cuenta.isChecked());
    await seccion.scrollIntoViewIfNeeded();
  });
}
