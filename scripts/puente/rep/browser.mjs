import assert from "node:assert/strict";
import { chromium } from "playwright";
import path from "node:path";
import { serve, out, url } from "../browser/apps.mjs";

export async function navegador(port, session, report) {
  const close = await serve("lc",null,port);
  const browser = await chromium.launch({headless:true,args:["--disable-background-networking","--disable-component-update",
    "--host-resolver-rules=MAP lc.localhost 127.0.0.1, MAP * ~NOTFOUND"]});
  const origin = url("lc");
  async function abrir(link,width, opciones = {}) {
    const target = new URL(link);
    assert.equal(target.origin,origin);
    assert.ok(!target.username && !target.password);
    const banco = target.pathname === "/tesoreria/conciliacion";
    if (!banco) assert.match(target.pathname,/^\/facturacion\/[a-f0-9-]{36}$/);
    const context = await browser.newContext({
      serviceWorkers:"block",locale:"es-MX",timezoneId:"America/Mexico_City",
      colorScheme:opciones.tema ?? "light", reducedMotion:"reduce",
      viewport:{width, height:opciones.alto ?? (width>600?920:785)},storageState:{cookies:[],
        origins:[{origin,localStorage:[{name:"sb-lc-auth-token",value:JSON.stringify(session)}]}]},
    });
    await context.route("**/*",async r=>{
      if(new URL(r.request().url()).origin===origin) return r.continue();
      report.salidas++;
      await r.abort();
    });
    await context.routeWebSocket("**/*",s=>s.close());
    const page = await context.newPage();
    page.setDefaultTimeout(24000);
    page.on("pageerror",e=>console.warn("Error de interfaz",e.message.slice(0,180)));
    page.on("response",async r=>{
      const route=new URL(r.url()).pathname;
      if(route.endsWith("/facturapi-cancelar-rep")){
        const d=await r.json().catch(()=>({}));
        report.ui.push({status:r.status(),fase:d.fase,error:d.error});
        console.log("UI",r.status(),d.fase??d.message);
      } else if(process.env.PUENTE_REP_DEBUG && r.status()>=400) console.log(route,r.status());
    });
    const capture=name=>page.screenshot({path:path.join(out,"rep",name+".png")});
    async function ver(retomar=false) {
      if(target.searchParams.has("mcpRep")) {
        await page.getByRole("button",{name:"Revisar sustitución",exact:true}).click();
      } else if (retomar) {
        await page.getByRole("button",{name:/Revisar sustitución de /}).click();
      } else {
        await page.getByRole("button",{name:"Más acciones del pago",exact:true}).first().click();
        await page.getByRole("menuitem",{name:/^(Sustituir REP|Revisar sustitución)$/}).click();
      }
      await page.getByRole("dialog").getByText(/Verificando el comprobante/).waitFor({state:"hidden"});
    }
    const dialog=page.getByRole("dialog");
    try {
      await page.goto(target.href,{waitUntil:"domcontentloaded",timeout:40000});
      if (!banco && !opciones.ficha) await ver();
    } catch(e) {
      await capture("fallo");
      console.log((await page.locator("body").innerText()).slice(-800));
      throw e;
    }
    return {page,dialog,ver,capture,close:()=>context.close()};
  }
  return {abrir, async stop(){await browser.close();close();}};
}
