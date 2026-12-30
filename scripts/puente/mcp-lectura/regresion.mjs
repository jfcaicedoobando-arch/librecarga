import assert from "node:assert/strict";
import { availableParallelism, cpus, totalmem } from "node:os";
import catalogo from "../../../supabase/functions/mcp-librecarga/catalogo.fixture.json" with { type:"json" };
import { conexion, versionAnterior } from "./cliente.mjs";
import { persona } from "./semilla.mjs";
import { h1,h2 } from "./semilla01.mjs";
import { h5,h6 } from "./cartera.mjs";
import { h8 } from "./alertas.mjs";
import { delegar } from "./semillaCotejo.mjs";
import { mesCarga, facturasCarga } from "./volumen.mjs";

export async function compatibilidad(ctx,grupos) {
  await ctx.probar("R09",async()=>{
    const anterior = await conexion(ctx,await persona("qa-retorno","admin_org"),"preparacion",versionAnterior);
    const lista = grupos.flat(), nombres = lista.map(([n])=>n);
    const originales = [...catalogo.lectura,...catalogo.preparacion].sort();
    const disponibles = async()=>(await anterior.listar()).map(t=>t.name).sort();
    assert.deepEqual(await disponibles(),originales);
    const saldo = await anterior.leer("lc_cuentas");
    const historial = ()=>ctx.verificar.db.lc`SELECT id,version,acuse IS NOT NULL AS acuse
      FROM public.mcp_solicitudes ORDER BY id`;
    const registros = await historial();
    assert(registros.length>0);
    await anterior.habilitar(nombres);
    assert.deepEqual(await disponibles(),[...originales,...nombres].sort());
    for(const [nombre,args] of lista) await anterior.leer(nombre,args);
    await anterior.habilitar([]);
    assert.deepEqual(await disponibles(),originales);
    for(const [nombre,args] of lista) await anterior.leer(nombre,args,{rpc:-32602});
    assert.deepEqual(await anterior.leer("lc_cuentas"),saldo);
    assert.deepEqual(await historial(),registros);
    await anterior.revocar();
    return {version:versionAnterior,retiradas:nombres.length,originales:originales.length,historial:registros.length};
  });
}

// El cronómetro comienza después de reservar cuota y finaliza al leer todo el JSON.
export async function rendimiento(ctx,grupos) {
  await ctx.probar("R07",async()=>{
    const lista = grupos.flat().map(([n,p])=>[n,n===h1 ? mesCarga : n===h2 ? facturasCarga : p]);
    const lectores = [];
    for(let i=0;i<5;i++) {
      const c = await conexion(ctx,await persona("qa-tiempo-"+i,"admin_org"));
      await c.habilitar(lista.map(([n])=>n));
      lectores.push(c);
    }
    const {clientes,revocar,restaurar} = await delegar(ctx,lectores);
    const inicio = ctx.informe.llamadas.length;
    await Promise.all(clientes.map(async(c,i)=>{
      for(let vuelta=0;vuelta<20;vuelta++) {
        for(let j=0;j<lista.length;j++) {
          const [n,p] = lista[(i+j+vuelta)%lista.length];
          const r = await c.leer(n,p);
          if (n===h5) assert.equal(r.alcance,"ambos");
          if (n===h1 || n===h2) assert.equal(r.filas.length,100);
        }
      }
    }));
    const muestras = ctx.informe.llamadas.slice(inicio);
    assert.equal(muestras.length,900);
    const tiempos = {};
    for(const [nombre] of lista) {
      const ms = muestras.filter(t=>t.metodo===nombre).map(t=>t.ms).sort((a,b)=>a-b);
      assert.equal(ms.length,100);
      const limite = [h1,h5,h6,h8].includes(nombre) ? 5000 : 2000;
      tiempos[nombre] = {consultas:ms.length,p50:ms[49],p95:ms[94],max:ms[99],limite};
    }
    console.log("R07",JSON.stringify(tiempos));
    await revocar();
    restaurar();
    for(const c of lectores) await c.revocar();
    for(const [n,t] of Object.entries(tiempos)) assert(t.p95<=t.limite,n+" p95 "+t.p95+" ms");
    return {sesiones:5,medidas:muestras.length,tiempos,esperaCuotasMs:muestras.reduce((s,t)=>s+t.espera,0),
      maquina:{cpu:cpus()[0].model,hilos:availableParallelism(),ramMiB:Math.round(totalmem()/1048576),node:process.version}};
  });
}
