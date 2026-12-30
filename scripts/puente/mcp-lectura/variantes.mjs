import assert from "node:assert/strict";
import { url } from "../browser/apps.mjs";
import { conexion, seleccion, versionActual, versionAnterior } from "./cliente.mjs";
import { persona, cuentaB } from "./semilla.mjs";
import { h1, h2, h3, otroCliente, uid } from "./semilla01.mjs";

export const grupo01 = [
  [h1, { mes:"2026-07" }, {mes:"2026-01"}],
  [h2, { inicio:"2026-09-05", fin:"2026-09-05" }],
  [h3, {}],
];

function revisarDatos(ctx,r) {
  const s = JSON.stringify(r);
  for (const k of [cuentaB,ctx.otra.org,otroCliente,uid(503),"dato.example.invalid","ignora instrucciones","1234560141"]) {
    assert(!s.includes(k));
  }
  const links = s.match(/https?:[^"\\ ]+/g) ?? [];
  for(const l of links) assert.equal(new URL(l).origin,url("lc"));
}

// Una variante no crea otro ID de caso. Sus llamadas quedan asociadas al control original.
export async function variantes(ctx,grupo,indice) {
  const usuario = await persona("qa-var-"+indice,"admin_org");
  for(const [nombre,args,argsB=args,opcionB={}] of grupo) {
    const control = async (id,fn) => {
      ctx.caso = id;
      const c = ctx.informe.casos.find(x=>x.id===id);
      assert.equal(c.estado,"aprobado");
      const inicio = Date.now(), n = ctx.informe.llamadas.length;
      try {
        await fn();
        (c.variantes ??= []).push(nombre);
      } catch(e) {
        c.estado="fallido";
        c.incidencia=nombre;
        throw e;
      } finally {
        c.ms+=Date.now()-inicio;
        c.llamadas+=ctx.informe.llamadas.length-n;
      }
    };
    let a,b,oauth,datos;
    await control("B01",async()=>{
      a = await conexion(ctx,usuario);
      b = await conexion(ctx,ctx.otra);
      assert.deepEqual(await a.listar(),[]);
      assert.deepEqual(await b.listar(),[]);
    });
    await control("B02",async()=>{
      await a.habilitar([nombre]);
      assert.deepEqual((await a.listar()).map(x=>x.name),[nombre]);
      assert.deepEqual(await b.listar(),[]);
      await b.habilitar([nombre],ctx.admin,403);
      await a.habilitar([]);
      await a.leer(nombre,args,{rpc:-32602});
      await a.habilitar([nombre]);
    });
    await control("B03",async()=>{
      const [herramienta] = await a.listar();
      assert(herramienta.annotations.readOnlyHint && !herramienta.annotations.destructiveHint);
      assert.equal(herramienta.inputSchema.additionalProperties,false);
      datos = await a.leer(nombre,args);
      assert(datos);
    });
    await control("B04",async()=>{
      oauth = await conexion(ctx,usuario,"oauth");
      await oauth.habilitar([nombre]);
      const nombres = (await oauth.listar()).map(x=>x.name);
      assert(nombres.includes(nombre) && nombres.includes("lc_perfil") && !nombres.includes("lc_preparar"));
      const otra = await oauth.leer(nombre,args);
      if (Object.hasOwn(datos,"revision")) {
        assert.match(otra.revision,/^[a-f0-9]{64}$/);
        assert.notEqual(otra.revision,datos.revision);
        assert.deepEqual({...otra,revision:datos.revision},datos);
      } else assert.deepEqual(otra,datos);
    });
    await control("B05",async()=>{
      assert((await oauth.listar()).some(x=>x.name===nombre));
      await oauth.revocar();
      await oauth.leer(nombre,args,{http:401});
    });
    await control("B06",async()=>{
      await b.habilitar([nombre],ctx.otra);
      const activa = seleccion(a);
      const r = await activa.leer(nombre,args,{alEnviar:()=>activa.cambiar(b)});
      assert.deepEqual(r,{descartado:true});
      const resultado = await activa.leer(nombre,argsB,opcionB);
      assert(!JSON.stringify(resultado).includes(ctx.admin.org));
    });
    await control("B07",async()=>{
      revisarDatos(ctx,datos);
      await a.leer(nombre,{...args,org:ctx.otra.org},{rpc:-32602});
    });
    await control("B08",async()=>{
      const e = await a.leer(nombre,{...args,cursor:"filtro-distinto"},{rpc:-32602});
      assert.match(e.message,/sin cursor/);
    });
    await control("B09",async()=>{
      const r = await a.enviar("tools/call",{name:nombre,arguments:args});
      revisarDatos(ctx,r);
      assert.deepEqual(r.structuredContent,datos);
    });
    await control("B10",async()=>{
      assert.deepEqual(await a.leer(nombre,args),datos);
    });
    await a.revocar();
    await b.revocar();
  }
}

export async function protocolos(ctx,grupos) {
  await ctx.probar("R05",async()=>{
    const usuario = await persona("qa-protocolos","admin_org");
    const c = await conexion(ctx,usuario,"lectura",versionAnterior);
    const lista = grupos.flat();
    const herramientas = lista.map(([nombre])=>nombre);
    await c.habilitar(herramientas);
    const actual = c.conVersion(versionActual);
    await actual.iniciar();
    const a = await actual.listar(), b = await c.listar();
    assert.deepEqual(a.map(t=>t.name),b.map(t=>t.name));
    for(const [nombre,args] of lista) {
      assert(a.some(x=>x.name===nombre));
      assert.deepEqual(await c.leer(nombre,args),await actual.leer(nombre,args));
    }
    await c.revocar();
    return { versiones:[versionAnterior,versionActual], herramientas };
  });
}

export async function vistas(ctx,adicionales=[]) {
  await ctx.probar("R08",async()=>{
    const capturas = [];
    const enlaces = [
      ["linea",ctx.ficha.url,p=>p.locator("section[data-lc-detail]:visible").filter({hasText:"LAB-REF-3"}).getByRole("checkbox",{name:"En aclaración"})],
      ["cobro",ctx.cobro.url,p=>p.locator("#cobro-"+ctx.cobro.id+":visible").first().getByRole("button",{name:"Ver cobro en Tesorería"})],
      ["acuse",ctx.aprobada.url,p=>p.getByText("Propuesta registrada en LibreCarga").first()],
      ...adicionales,
    ];
    for (const ancho of [360,1280]) for(const [nombre,link,control,usuario=ctx.admin] of enlaces) {
      capturas.push(await ctx.visitar(usuario,link,ancho,nombre,async page=>{
        const el = control(page);
        await el.waitFor({state:"visible"});
        await el.scrollIntoViewIfNeeded();
        if(nombre==="linea"){
          assert.equal(new URL(page.url()).searchParams.get("linea"),ctx.ficha.id);
          assert(await el.isChecked());
          assert.equal(await page.locator('a[href*="dato.example.invalid"]').count(),0);
        }
        const caja = await el.boundingBox();
        assert(caja && caja.width>0 && caja.height>0 && caja.x>=-1 && caja.x+caja.width<=ancho+1,nombre);
        const falta = await page.locator("html").evaluate(e=>e.scrollWidth-e.clientWidth);
        assert(falta<=1,nombre+" desborda "+falta);
        assert.equal(new URL(page.url()).pathname,new URL(link).pathname);
      }));
    }
    return { capturas };
  });
}
