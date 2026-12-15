import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { summarize, expectedCases } from "./ci-report.mjs";
import { checks, fingerprints } from "./local-evidence.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const args = checks(false).map(([, command]) => command.slice(1).join(" ").replace("scripts/puente/", ""));
test("ordena el avance histórico, pruebas de contrato, venta y cobro contable", () => {
  assert.deepEqual(args.slice(1, 7), [
    "local-replay.mjs lc --base", "local-replay.mjs lp --base", "local-check.mjs --base",
    "local-independent.mjs --base", "local-replay.mjs lc", "local-replay.mjs lp",
  ]);
  assert.deepEqual(args.slice(-17), [
    "local-integration.mjs --lost-ack --correction", "local-boundaries.mjs", "local-contract.mjs", "local-sale.mjs",
    "local-collection.mjs receipt", "local-review-collection.mjs receipt", "local-collection.mjs rep",
    "local-review-collection.mjs rep", "local-collection.mjs cancel", "local-review-collection.mjs cancel",
    "local-foreign.mjs", "local-foreign-integrity.mjs", "local-regression.mjs", "local-adjustment.mjs",
    "local-rounding.mjs", "local-rounding.mjs --last-cent", "local-independent.mjs",
  ]);
  assert.equal(checks(true).length, checks(false).length + 1);
  assert.ok(args.every(command => !command.includes("checkpoint")));
});
test("los dos planes se pueden consultar sin Docker y sin crear evidencia", () => {
  const target = path.join(os.tmpdir(), randomUUID());
  const env = { ...process.env, DOCKER_HOST: "unix:///motor-que-no-existe", PATH: "" };
  for (const [script, argv, expected] of [
    ["local-evidence.mjs", ["--plan", "--direct", "--out", target], "local-review-collection.mjs cancel"],
    ["local-replay-direct.mjs", ["--plan"], "UUID propio"],
  ]) {
    const result = execFileSync(process.execPath, [path.join(dir, script), ...argv], { env, encoding: "utf8" });
    assert.ok(result.includes(expected));
    assert.equal(fs.existsSync(target), false);
  }
});
test("el replay con UUID no comparte nombre de contenedor ni de red con pc", () => {
  const namespace = "replay-" + "a".repeat(32);
  const script = "import { containerName,net } from './local-docker.mjs'; console.log(containerName('lc','db'),containerName('lp','storage'),net);";
  for (const [prefix, network] of [[namespace, namespace + "-interno"], ["pc", "pc-puente-interno"]]) {
    const env = { ...process.env };
    if (prefix === "pc") delete env.PUENTE_DIRECT_REPLAY_ID;
    else env.PUENTE_DIRECT_REPLAY_ID = namespace;
    const actual = execFileSync(process.execPath, ["--input-type=module", "-e", script], { cwd: dir, env, encoding: "utf8" });
    assert.equal(actual.trim(), [prefix + "-lc-db", prefix + "-lp-storage", network].join(" "));
  }
});
test("sólo reconoce huellas de un catálogo completo", () => {
  const digest = "4".repeat(64);
  const sample = ["HUELLA_MIGRACIONES lc 487 " + digest, "línea informativa", "HUELLA_MIGRACIONES lp 60 inválida"].join("\r\n");
  assert.deepEqual(fingerprints(sample), { lc: { archivos: 487, sha256: digest } });
});

test("la evidencia cruzada rechaza resultados parciales, otros commits y regresiones fallidas", () => {
  const lc = "a".repeat(40), lp = "b".repeat(40);
  const commits = { libreCarga: lc, librePaq: lp };
  const estado = "aprobado";
  const report = {
    cases: [...expectedCases],
    api: { estado, commits, etapas: checks(true).map(([nombre]) => ({ nombre, estado, coincideConActualizacion: true })) },
    ui: { estado, commits, polizasAntes: 0, polizasDespues: 2,
      pruebas: ["link", "foreign", "foreign", "isolation", "reconcile"].map(nombre => ({ nombre, estado, detalle: "privado" })) },
    admin: { estado, commits: { ...commits }, diarioIntacto: true,
      pruebas: ["permisos", "suspension", "reintentos", "escritorio", "movil", "soporte", "contabilidad"]
        .map(nombre => ({ nombre, estado, detalle: "privado" })) },
    r19: { estado, bases: { lc, lp }, resultados: [{ estado, hallazgos: [
      "FIN-01", "FIN-02", "FIN-03", "FIN-04", "FIN-05", "FIN-06", "FIN-07", "FIN-08", "FIN-09",
      "LOG-01", "LOG-02", "TES-01", "COM-01", "CIE-01", "UI-01", "UI-02", "UI-03", "UI-04", "UI-05",
    ] }] },
    r15: { estado, bases: { lc, lp }, pruebas: [
      { estado, nombre: "aplicacion", ids: Array.from({ length: 15 }, (_, i) => "AF-" + String(i + 1).padStart(2, "0")) },
      ...["independiente", "independiente-ui", "devolucion", "baja-sin-acuse", "traspaso"].map(nombre => ({ nombre, estado, ids: [] })),
    ] },
    r17: { estado, bases: { lc, lp }, pruebas: [{ estado: "aprobada", ids: Array.from({ length: 17 }, (_, i) => "A" + String(i + 1).padStart(2, "0")) }] },
  };
  const result = summarize(report, lc, lp);
  assert.equal(result.estado, estado);
  assert.doesNotMatch(JSON.stringify(result), /privado/);
  assert.equal(summarize(report, lp, lc).estado, "fallido");
  for (const key of Object.keys(report)) assert.equal(summarize({...report, [key]: null}, lc, lp).estado, "fallido");
  for (const mutate of [
    r => r.cases.splice(0, 1),
    r => r.cases.pop(),
    r => r.api.etapas.pop(),
    r => { r.api.etapas.at(-1).coincideConActualizacion = false; },
    r => r.ui.pruebas.splice(1, 1),
    r => { r.ui.polizasDespues++; },
    r => { r.admin.diarioIntacto = false; },
    r => { r.admin.commits.librePaq = lc; },
    r => { r.admin.pruebas.splice(1, 1); },
    r => { r.admin.pruebas[2].nombre = "soporte"; },
    r => { r.admin.pruebas[0].estado = "fallido"; },
    r => { r.r19.resultados[0].hallazgos[0] = "FIN-99"; },
    r => { r.r15.pruebas[0].ids.pop(); },
    r => { r.r15.pruebas.pop(); },
    r => { r.r15.bases.lp = lc; },
    r => { r.r15.pruebas[1].estado = "fallido"; },
    r => { r.r17.pruebas[0].ids[0] = "A02"; },
    r => { r.r17.bases.lc = lp; },
    r => { r.r17.pruebas[0].estado = "fallida"; },
  ]) {
    const copy = structuredClone(report);
    mutate(copy);
    assert.equal(summarize(copy, lc, lp).estado, "fallido");
  }
});

test("el empaquetado exige ambas funciones en la copia bajo prueba", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "lc-bundle-"));
  try {
    const current = path.join(temp,"candidato");
    const script = path.join(current,"scripts/puente/bundle-edges.ts");
    fs.mkdirSync(path.dirname(script),{recursive:true});
    fs.copyFileSync("scripts/puente/bundle-edges.ts",script);
    const entry = (repo,fn) => path.join(temp,repo,"supabase/functions",fn,"index.ts");
    const prepare = (repo,fn) => {
      const file=entry(repo,fn);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file, 'export const origin = "' + repo + '"');
    };
    prepare("LibreCarga","librepaq-sync");
    prepare("LibrePaq","librecarga");
    const run=()=>execFileSync("bun",["run",script],{cwd:current,stdio:"pipe"});
    assert.throws(run,/Falta la función librepaq-sync/);
    prepare("candidato","librepaq-sync");
    run();
    assert.match(fs.readFileSync(path.join(temp,"edge-lc/index.ts"),"utf8"), /candidato/);
    fs.unlinkSync(entry("LibrePaq","librecarga"));
    assert.throws(run,/Falta la función librecarga/);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
});
