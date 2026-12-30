import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { out } from "../browser/apps.mjs";
import { docker } from "../local-docker.mjs";
import casos from "./casos.json" with { type:"json" };

const leer = archivo=>JSON.parse(fs.readFileSync(archivo,"utf8"));
const guardar = (archivo,objeto)=>fs.writeFileSync(archivo,JSON.stringify(objeto,null,2)+"\n");

// Cada caso ya comprobó sus valores exactos. Sólo el acuse creado en H3-09 es aleatorio.
// Las cuotas y el último uso de una sesión dependen de los minutos transcurridos.
function resultado({id,obtenido:r}) {
  if (id==="H3-09") {
    assert.match(r.acuses[1],/^[a-f0-9-]{36}$/);
    return {...r,acuses:[r.acuses[0],"acuse-generado"]};
  }
  if (id==="R04") {
    return {comparaciones:r.comparaciones,diferencias:r.diferencias,
      saldo:r.saldo.map(({archivos,pausa})=>({archivos,pausa}))};
  }
  if (id==="R07") {
    assert.equal(r.medidas,900);
    assert.equal(Object.keys(r.tiempos).length,9);
    const limites = Object.entries(r.tiempos).map(([nombre,t])=>{
      assert(t.consultas===100 && t.p95<=t.limite);
      return [nombre,t.limite];
    });
    return {sesiones:r.sesiones,medidas:r.medidas,limites};
  }
  return r;
}

function comparable(r) {
  assert.deepEqual(r.pendientes,["R10"]);
  assert.equal(r.aprobados,119);
  assert.deepEqual(r.fallidos,[]);
  assert.deepEqual(r.erroresCierre,[]);
  assert.deepEqual(r.accesosVigentes,{lc:0,lp:0});
  assert.deepEqual(r.cambios,[]);
  assert.equal(r.comprobaciones,r.llamadas.length);
  assert.deepEqual(r.casos.map(({id,escenario,esperado})=>({id,escenario,esperado})),casos);
  const lecturas = r.casos.filter(c=>c.id!=="R10").map(c=>{
    assert.equal(c.estado,"aprobado");
    assert(c.obtenido);
    return {id:c.id,variantes:c.variantes,llamadas:c.llamadas,obtenido:resultado(c)};
  });
  // Las cinco sesiones reciben las respuestas en distinto orden.
  const llamadas = r.llamadas.map(x=>JSON.stringify([x.caso,x.empresa,x.rol,x.modo,x.version,x.metodo,x.http,x.codigo])).sort();
  return {versiones:r.versiones,historial:r.historial,semilla:r.semilla,zona:r.zona,dia:r.dia,
    tablas:r.tablas,capturas:r.capturas,lecturas,llamadas};
}

function instalar(id,versiones,parte) {
  const nombre = id+"-"+parte;
  execFileSync(process.execPath,["scripts/puente/mcp-lectura/laboratorio.mjs","--perfil","lecturas","--etapa","04",
    "--id",nombre,"--lc",versiones.lc,"--lp",versiones.lp,"--parte",parte],{stdio:"inherit"});
  const ruta = path.join(out,"lecturas",nombre,"resultado.json");
  const acta = path.join(out,"evidencia",nombre,"resumen.json");
  const r = leer(ruta), s = leer(acta);
  assert.equal(r.estado,"pendiente de comparación");
  assert.equal(s.retirados,10);
  assert(s.ok);
  assert.equal(r.id,nombre);
  assert.deepEqual(r.versiones,versiones);
  assert.deepEqual(s.versiones,versiones);
  assert.deepEqual(s.historial,r.historial);
  for(const captura of r.capturas) assert(fs.statSync(path.join(path.dirname(ruta),captura.archivo)).size>0);
  return {r,s,ruta,acta,datos:comparable(r)};
}

// Sólo se certifican las dos instalaciones una vez concluida la segunda limpieza.
export function repetir(id,versiones) {
  assert(id.length<=39);
  const recursos = ()=>["ps -aq --no-trunc","network ls -q --no-trunc","volume ls -q"]
    .map(cmd=>docker(cmd.split(" ")).stdout.trim().split("\n").sort());
  const inicial = recursos();
  const a = instalar(id,versiones,"a");
  assert.deepEqual(recursos(),inicial,"Recursos pendientes de la primera instalación");
  const b = instalar(id,versiones,"b");
  assert.deepEqual(recursos(),inicial,"Recursos pendientes de la segunda instalación");
  assert.deepEqual(a.datos,b.datos,"Las instalaciones difieren en casos, llamadas o resultados");
  for(const {r,s,ruta,acta} of [a,b]) {
    const prueba = r.casos.find(c=>c.id==="R10");
    prueba.estado = "aprobado";
    prueba.obtenido = {instalaciones:[a.r.id,b.r.id],comparados:119,contenedoresRetirados:20,diferencias:0};
    prueba.llamadas = 0;
    prueba.ms = Date.now()-Date.parse(a.s.inicio);
    r.estado = "aprobado";
    r.aprobados = r.casos.filter(c=>c.estado==="aprobado").length;
    r.pendientes = r.casos.filter(c=>c.estado==="pendiente").map(c=>c.id);
    assert.equal(r.aprobados,120);
    s.aprobados = r.aprobados;
    s.comparado = true;
    guardar(ruta,r);
    guardar(acta,s);
    console.log(r.id,"R10 aprobado, 120/120",versiones);
  }
}
