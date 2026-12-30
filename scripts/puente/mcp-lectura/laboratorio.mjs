// Entrada de CI para los perfiles B y C. Se ejecuta en un espacio de red sin salida.
import { strict as assert } from "node:assert";
import { execFileSync, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as pausa } from "node:timers/promises";
import { parseArgs } from "node:util";
import { out } from "../browser/apps.mjs";
import { assertLocalDocker, docker, net, root } from "../local-docker.mjs";
import { previo, verificar } from "./aislamiento.mjs";

const { values: { perfil, etapa, lc, lp, id, parte } } = parseArgs({ options: {
  perfil: { type: "string" }, etapa: { type: "string" }, lc: { type: "string" },
  lp: { type: "string" }, id: { type: "string" }, parte:{type:"string"},
} });
assert(["rep","fiscal","lecturas"].includes(perfil));
assert.match(id, /^[a-z][a-z0-9-]{1,40}$/);
assert.equal(process.cwd(), root);
const owner = randomUUID().replaceAll("-", "");
const salida = path.join(out, "evidencia", id);
const previoArchivo = path.join(out, "lecturas", id);
assert(!fs.existsSync(salida) && !fs.existsSync(previoArchivo), "Usa un identificador nuevo");
const versiones = { lc, lp };
previo(versiones);
assertLocalDocker();
const doble = perfil==="lecturas" && etapa==="04";
if (doble && parte===undefined) {
  const { repetir } = await import("./repetir.mjs");
  repetir(id,versiones);
  process.exit(0);
}
if (parte!==undefined) assert(doble && ["a","b"].includes(parte) && id.endsWith("-"+parte));
const tomados = docker(["ps","-a","--format","{{.Names}}"]).stdout.split(/\r?\n/);
assert(!tomados.some(n => /^pc-(lc|lp)-/.test(n)), "Servicios del puente ya ocupados");
const redPrevia = docker(["network","inspect",net], { ignore: true });
if (!redPrevia.status) {
  const [red] = JSON.parse(redPrevia.stdout);
  assert(red.Internal && !Object.keys(red.Containers).length && red.Labels["dev.librecarga.puente-contable"] === "local-v1");
}
fs.mkdirSync(salida,{ recursive: true });
const resumen = { id, perfil, etapa, versiones, inicio: new Date().toISOString(), suites: [], ok: false };
const env = { ...process.env, PUENTE_LAB_ID: owner, PUENTE_CASES: path.join(salida, "casos.txt") };
const node = process.execPath;
function correr(bin, ...args) { execFileSync(bin, args, { env, stdio:"inherit" }); }
const run = (archivo, ...args) => correr(node, "scripts/puente/" + archivo + ".mjs", ...args);
const etiquetas = ["--filter", "label=dev.librecarga.laboratorio=" + owner];
function limpiar() {
  const ids = docker(["ps","-aq","--no-trunc",...etiquetas]).stdout.trim().split("\n").filter(Boolean);
  for (const contenedor of ids) {
    const [c] = JSON.parse(docker(["inspect",contenedor]).stdout);
    assert.equal(c.Id, contenedor);
    assert.match(c.Name, /^\/pc-(lc|lp)-(db|gateway|rest|storage|auth)$/);
    assert.equal(c.HostConfig.NetworkMode, net);
    assert.equal(c.Config.Labels["dev.librecarga.laboratorio"],owner);
  }
  if (ids.length) docker(["rm","-fv",...ids]);
  assert.equal(docker(["ps","-aq",...etiquetas]).stdout.trim(), "");
  const red = docker(["network","ls","--format","{{.Name}}",...etiquetas]).stdout.trim();
  if (red) {
    assert.equal(red,net);
    docker(["network","rm",net]);
  }
  resumen.retirados = ids.length;
}
const proxy = spawn(node,["scripts/puente/local-loopback.mjs"], { env, stdio:"inherit" });
try {
  await pausa(750);
  assert.equal(proxy.exitCode, null, "Loopback ocupado");
  run("local-services","core");
  for (const key of ["lc","lp"]) run("local-replay",key);
  resumen.historial = await verificar();
  if (perfil !== "lecturas") run("local-fixtures","lc","lp");
  if (perfil !== "fiscal") run("browser/apps","--build",...(perfil === "rep" ? ["lc"] : ["lc","lp"]));
  correr("bun","--no-env-file","scripts/puente/rep/bundle.mjs");
  if (perfil === "lecturas") {
    run("mcp-lectura/run","--etapa",etapa,"--id",id,"--lc",lc,"--lp",lp);
    const r = JSON.parse(fs.readFileSync(path.join(previoArchivo,"resultado.json"),"utf8"));
    assert.equal(r.estado,doble ? "pendiente de comparación" : "aprobado");
    assert.deepEqual(r.versiones, versiones);
    resumen.aprobados = r.aprobados;
  } else {
    const suites = perfil === "rep" ? ["resultado","cohorte","previa","remesas"] : ["fiscal"];
    for (const [i, nombre] of suites.entries()) {
      if (i > 0) await pausa(61000);
      run("rep/run",...(nombre === "resultado" ? [] : ["--" + nombre]));
      const r = JSON.parse(fs.readFileSync(path.join(out,"rep", nombre + ".json"),"utf8"));
      assert(r.ok && !r.salidas);
      resumen.suites.push({ nombre, ok: r.ok, salidas: r.salidas, llamadas: r.mcp.length, pacSimulado: r.pac.length });
    }
  }
  assert.equal(proxy.exitCode, null);
  resumen.ok = true;
} finally {
  try {
    if (proxy.exitCode === null && !proxy.signalCode) {
      const cerrado = once(proxy, "close");
      proxy.kill();
      await cerrado;
    }
    limpiar();
  } catch (e) {
    resumen.ok = false;
    throw e;
  } finally {
    resumen.fin = new Date().toISOString();
    fs.writeFileSync(path.join(salida,"resumen.json"), JSON.stringify(resumen,null,2) + "\n");
  }
}
