import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checkNetwork, url } from "../browser/apps.mjs";
import { address } from "../local-fixtures.mjs";
import { docker, net, paq, root, sql } from "../local-docker.mjs";

const pares = { lc: root, lp: paq };
const run = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, encoding: "utf8" }).trim();
const digest = body => createHash("sha256").update(body).digest("hex");
const lines = file => fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean);
const umbral = ["anon", "authenticated", "service_role"];
const local = {
  lc: ["http://127.0.0.1:58431", "http://lc.localhost:58531"],
  lp: ["http://127.0.0.1:58441", "http://lp.localhost:58541"],
};

export function destinos(origins) {
  assert.deepEqual(origins, local, "R01. Únicamente orígenes exactos del laboratorio");
}

function historial(key) {
  const folder = pares[key], dir = "supabase/schema/squash/";
  const incluidos = new Set(key === "lc" ? ["included.txt", "data-only.txt"]
    .flatMap(file => lines(path.join(folder, dir, file))) : []);
  const scripts = fs.readdirSync(path.join(folder, "supabase/migrations"))
    .filter(x => x.endsWith(".sql") && !incluidos.has(x)).map(x => "supabase/migrations/" + x);
  if (key === "lc") scripts.push(dir + "baseline_squash_v13_821_0.sql",
    ...run(root, process.execPath, ["scripts/ci/drizzle-history/control.mjs", "list"]).split(/\r?\n/));
  const ledger = scripts.sort().map(file => {
    const body = fs.readFileSync(path.join(folder, file), "utf8").replace(/^\uFEFF/, "").replaceAll("\r\n", "\n");
    return file + "\t" + digest(body);
  }).join("\n");
  return { huella: digest(ledger), archivos: scripts.length };
}

function validar(prueba, esperado) {
  assert.equal(prueba.marca, esperado.marca, "R02. Falta el marcador de laboratorio");
  assert.equal(prueba.cron, "off", "R02. Hay tareas programadas activas");
  assert.equal(prueba.huella, esperado.huella, "R02. Historial distinto del checkout");
  assert.equal(prueba.usuarios, "0", "R02. La instalación debe estar vacía");
}

export function previo(versiones) {
  const origins = Object.fromEntries(Object.keys(pares).map(k => [k, [address(k), url(k)]]));
  for (const invalido of ["https://qa-remoto.invalid", "http://127.0.0.1:1234", "http://lc.localhost:58531/otro"]) {
    assert.throws(() => destinos({ ...origins, lc: [invalido, origins.lc[1]] }), /R01/);
  }
  destinos(origins);
  assert(!process.env.PUENTE_DIRECT_REPLAY_ID);
  assert.equal(process.platform, "linux");
  assert(!lines("/proc/net/route").some(row => row.split(/\s+/)[1] === "00000000"), "Se detectó una ruta por defecto");
  for (const name of ["SUPABASE_URL","SUPABASE_SERVICE_ROLE_KEY","VITE_SUPABASE_URL","SENTRY_DSN","DATABASE_URL"]) {
    assert(!process.env[name], "Variable de entorno no permitida en el proceso");
  }
  for (const [key, folder] of Object.entries(pares)) {
    assert(!fs.readdirSync(folder).some(f => /^\.env(?:$|\.(?:local|production|test|development|puente)(?:\.local)?$)/.test(f)));
    assert.match(versiones[key], /^[a-f0-9]{40}$/);
    assert.equal(run(folder, "git", ["rev-parse", "HEAD"]), versiones[key]);
    assert.equal(run(folder, "git", ["status", "--porcelain"]), "", "Checkout con cambios");
  }
  return origins;
}

export async function verificar() {
  checkNetwork();
  const servicios = Object.keys(pares).flatMap(k => ["db","auth","rest","storage","gateway"].map(s => "pc-" + k + "-" + s));
  const items = JSON.parse(docker(["inspect", ...servicios]).stdout);
  for (const item of items) {
    assert.equal(item.Config.Labels["dev.librecarga.puente-contable"], "local-v1");
    assert.equal(item.State.Running, true);
    assert.deepEqual(Object.keys(item.NetworkSettings.Networks), [net]);
  }
  const red = JSON.parse(docker(["network","inspect",net]).stdout)[0];
  assert.deepEqual(Object.values(red.Containers).map(s => s.Name).sort(), servicios.sort(), "Sólo servicios base");
  const resultado = {};
  for (const key of Object.keys(pares)) {
    const esperado = { marca: "puente-local-" + key, ...historial(key) };
    const health = await fetch(address(key) + "/health", { redirect: "error", signal: AbortSignal.timeout(10000) });
    assert.equal(health.status, 200);
    const registros = sql(key, 'SELECT file || chr(9) || sha FROM puente_test.migrations ORDER BY file COLLATE "C"');
    const actual = {
      marca: await health.text(), cron: sql(key, "SHOW cron.launch_active_jobs"), huella: digest(registros),
      usuarios: sql(key, "SELECT count(*) FROM auth.users"),
    };
    assert.throws(() => validar({ ...actual, marca: "" }, esperado), /marcador/);
    assert.throws(() => validar({ ...actual, huella: digest(registros.slice(1)) }, esperado), /Historial/);
    validar(actual, esperado);
    resultado[key] = esperado;
  }
  for (const role of umbral) {
    assert.equal(sql("lc", "SELECT has_schema_privilege('" + role + "','mcp_privado','USAGE')"), "f");
  }
  return resultado;
}
