import { volumen } from "./volumen.mjs";
import { compatibilidad,rendimiento } from "./regresion.mjs";
import { grupo03,seguimientos } from "./comercial.mjs";
import { abrirNavegador } from "./navegador.mjs";
import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import fs from "node:fs";
import path from "node:path";
import casos from "./casos.json" with { type: "json" };
import { out } from "../browser/apps.mjs";
import { sql } from "../local-docker.mjs";
import { previo, verificar } from "./aislamiento.mjs";
import { iniciarMcp } from "./servidor.mjs";
import { limitar } from "./cliente.mjs";
import { sembrar } from "./semilla.mjs";
import { observadores } from "./integridad.mjs";
import { conexion } from "./cliente.mjs";
import { h1,h2,h3,preparar01 } from "./semilla01.mjs";
import { grupo01, protocolos, variantes, vistas } from "./variantes.mjs";
import { persona } from "./semilla.mjs";
import { solicitudes } from "./solicitudes.mjs";
import { facturacion } from "./facturacion.mjs";
import { excepciones, cruceCobro } from "./excepciones.mjs";
import { margenes } from "./margen.mjs";
import { alertas,enJunio } from "./alertas.mjs";
import { cotejos, grupo02 } from "./cotejo.mjs";
import { remesas } from "./remesa.mjs";
import { cartera } from "./cartera.mjs";
import { comunes } from "./comunes.mjs";

const { values: { etapa, lc, lp, id } } = parseArgs({ options: {
  etapa: { type: "string" }, lc: { type: "string" }, lp: { type: "string" }, id: { type: "string" },
} });
assert.match(id, /^[a-z][a-z0-9-]{1,40}$/);
assert(["00","01","02","03","04"].includes(etapa), "Etapa no disponible");
assert.equal(casos.length, 120);
assert.equal(new Set(casos.map(c => c.id)).size, 120);
const carpeta = path.join(out, "lecturas", id);
fs.mkdirSync(path.dirname(carpeta), { recursive: true });
fs.mkdirSync(carpeta);
const archivo = path.join(carpeta, "resultado.json");
const informe = {
  id, etapa, estado: "en curso", inicio: new Date().toISOString(), versiones: { lc, lp },
  semilla: "lecturas-v1", zona: "America/Mexico_City", cliente: "qa-lecturas/1.0.0",
  red: { externa: 0, correo: 0, pac: 0, puente: 0, jwks: 0, rpc: 0, cotejo: 0, corte: 0 },
  comprobaciones: 0, cambios: [], llamadas: [],
  casos: casos.map(c => ({ ...c, estado: "pendiente" })),
};
const guardar = () => {
  informe.aprobados = informe.casos.filter(c => c.estado === "aprobado").length;
  informe.fallidos = informe.casos.filter(c => c.estado === "fallido").map(c => c.id);
  informe.pendientes = informe.casos.filter(c => c.estado === "pendiente").map(c => c.id);
  fs.writeFileSync(archivo + ".tmp", JSON.stringify(informe, null, 2) + "\n");
  fs.renameSync(archivo + ".tmp", archivo);
};
const detalle = e => String(e?.message ?? e).replace(/(?:lc|lp)_mcp_[a-f0-9]{64}|eyJ[\w.-]{25,}/g, "[omitido]").slice(0,600);
const ctx = { enlaces: [], informe, carpeta, terminar: [], limitar: limitar(), probar };
async function probar(codigo, accion) {
  const c = informe.casos.find(item => item.id === codigo);
  assert.equal(c?.estado, "pendiente", "Caso duplicado o desconocido " + codigo);
  ctx.caso = codigo;
  c.estado = "en curso";
  const inicio = Date.now(), llamadas = informe.llamadas.length;
  guardar();
  try {
    c.obtenido = await accion();
    assert(c.obtenido && Object.keys(c.obtenido).length, "Falta el resultado comprobado");
    c.estado = "aprobado";
  } catch (e) {
    c.estado = "fallido";
    c.incidencia = detalle(e);
    throw e;
  } finally {
    c.ms = Date.now() - inicio;
    c.llamadas = informe.llamadas.length - llamadas;
    guardar();
    console.log(codigo, c.estado, c.ms, "ms", c.llamadas, "llamadas");
  }
}

const obligatorios = codigo => (etapa >= "03" && /^H[789]-|^X(?:08|09|10)$|^R0[679]$/.test(codigo)) || (etapa >= "02" && /^H[456]-|^X0[3-7]$/.test(codigo)) || (etapa >= "01" && /^H[123]-|^X0[12]$|^R0[58]$/.test(codigo)) || /^B\d\d$|^R0[1-4]$/.test(codigo);
try {
  await probar("R01", async () => previo(informe.versiones));
  await probar("R02", async () => informe.historial = await verificar());
  ctx.verificar = await observadores(informe, ctx.terminar);
  await sembrar(ctx);
  ctx.lc = await iniciarMcp("lc", informe.red, ctx.terminar);
  ctx.lp = await iniciarMcp("lp", informe.red, ctx.terminar);
  ctx.visitar = await abrirNavegador(ctx);
  await comunes(ctx);
  if (etapa >= "01") {
    ctx.caso = "preparacion";
    await preparar01(ctx);
    const principal = await conexion(ctx,await persona("qa-fiscal","contador"),"lectura");
    await principal.habilitar([h1,h2]);
    await excepciones(ctx,principal);
    await facturacion(ctx,principal);
    await cruceCobro(ctx,principal);
    await principal.revocar();
    ctx.caso = "preparacion";
    const titular = await conexion(ctx,ctx.admin,"preparacion");
    await titular.habilitar([h1,h3]);
    await solicitudes(ctx,titular);
    await titular.revocar();
    if (etapa >= "02") {
      ctx.caso = "preparacion";
      await cartera(ctx);
      ctx.caso = "preparacion";
      await remesas(ctx);
      ctx.caso = "preparacion";
      await cotejos(ctx);
    }
    if (etapa >= "03") {
      ctx.caso = "preparacion";
      await enJunio(ctx,()=>alertas(ctx));
      ctx.caso = "preparacion";
      await margenes(ctx);
      ctx.caso = "preparacion";
      await enJunio(ctx,()=>seguimientos(ctx));
    }
    await variantes(ctx,grupo01,1);
    if (etapa >= "02") await variantes(ctx,grupo02,2);
    if (etapa >= "03") await variantes(ctx,grupo03,3);
    const grupos = etapa >= "03" ? [grupo01,grupo02,grupo03] : etapa >= "02" ? [grupo01,grupo02] : [grupo01];
    await protocolos(ctx,grupos);
    await vistas(ctx,ctx.enlaces);
    if (etapa >= "03") {
      await compatibilidad(ctx,grupos);
      await volumen(ctx);
      await rendimiento(ctx,grupos);
    }
  }
  await probar("R03", async () => {
    assert(informe.red.jwks > 0 && informe.red.rpc > 0);
    for (const k of ["externa", "correo", "pac", "puente"]) assert.equal(informe.red[k], 0, k);
    assert.equal(sql("lc", "SELECT count(*) FROM public.mcp_accesos WHERE rep_fiscal OR rep_agrupado"), "0");
    return { ...informe.red };
  });
  await probar("R04", async () => {
    assert.equal(informe.comprobaciones, informe.llamadas.length);
    assert(informe.comprobaciones > 0);
    assert.deepEqual(informe.cambios, []);
    const saldo = await ctx.verificar.foto();
    const tecnicas = await ctx.verificar.actividad();
    assert(tecnicas.lc.some(x => x.tabla === "public.ratelimit_buckets"));
    return { comparaciones: informe.comprobaciones, diferencias: 0, tecnicas, saldo };
  });
  for (const c of informe.casos.filter(c => obligatorios(c.id))) assert.equal(c.estado,"aprobado",c.id);
  for (const c of informe.casos.filter(c=>c.estado==="aprobado")) {
    assert.equal(c.llamadas,informe.llamadas.filter(l=>l.caso===c.id).length,c.id);
  }
  informe.estado = etapa==="04" ? "pendiente de comparación" : "aprobado";
} catch (e) {
  informe.estado = "fallido";
  informe.incidencia = detalle(e);
  console.error(informe.incidencia, String(e.stack).split("\n").filter(x => x.includes(" at ")).slice(0,5).join("\n"));
} finally {
  informe.erroresCierre = [];
  for (const stop of ctx.terminar.reverse()) {
    try { await stop(); } catch (e) { informe.erroresCierre.push(detalle(e)); }
  }
  if (ctx.verificar) {
    try {
      informe.accesosVigentes = {
        lc: Number(sql("lc", "SELECT count(*) FROM public.mcp_accesos WHERE revocado IS NULL")),
        lp: Number(sql("lp", "SELECT count(*) FROM public.erp27_mcp_keys WHERE revoked_at IS NULL")),
      };
      assert.deepEqual(informe.accesosVigentes, { lc: 0, lp: 0 });
    } catch (e) { informe.erroresCierre.push(detalle(e)); }
  }
  if (informe.erroresCierre.length) informe.estado = "fallido";
  informe.fin = new Date().toISOString();
  guardar();
  console.log("Etapa", etapa, informe.estado, informe.aprobados, "IDs de 120", archivo);
  if (!["aprobado","pendiente de comparación"].includes(informe.estado)) process.exitCode = 1;
}
