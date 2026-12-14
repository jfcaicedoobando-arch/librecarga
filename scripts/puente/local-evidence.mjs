import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { assertLocalDocker } from "./local-docker.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(dir, "../..");
const paq = path.resolve(root, "../LibrePaq");
const help = "node scripts/puente/local-evidence.mjs [--plan | --run] [--direct] [--out <directorio nuevo>]";
const sha = value => createHash("sha256").update(value).digest("hex");
const cmd = (file, ...args) => ["node", "scripts/puente/" + file + ".mjs", ...args];

export function checks(direct) {
  const stages = [
    ["Plataforma local LC y LP", cmd("local-services", "core")],
    ["Catálogo anterior de LibreCarga", cmd("local-replay", "lc", "--base")],
    ["Catálogo anterior de LibrePaq", cmd("local-replay", "lp", "--base")],
    ["Comprobación de ambos catálogos anteriores", cmd("local-check", "--base")],
    ["Empresa independiente antes de instalar el puente", cmd("local-independent", "--base")],
    ["Migraciones del puente en LibreCarga", cmd("local-replay", "lc")],
    ["Migraciones del puente en LibrePaq", cmd("local-replay", "lp")],
    ["Empaquetado local de las dos Edge", ["bun", "run", "scripts/puente/bundle-edges.ts"]],
    ["Inicio de las Edge locales", cmd("local-services", "edge")],
    ["Red interna, servicios y catálogos finales", cmd("local-check")],
    ["Usuarios, organizaciones y empresas sintéticas", cmd("local-fixtures", "lc", "lp")],
    ["XML privado en ambos Storage", cmd("local-storage")],
    ["Fuentes de LC y recepción de LP en PostgreSQL", cmd("local-sql")],
    ["Devengo, pérdida de acuse, reintentos, corrección y reversión", cmd("local-integration", "--lost-ack", "--correction")],
    ["Permisos de vinculación, fecha de corte, RFC y revocación", cmd("local-boundaries")],
    ["Contrato HTTP y ejecución programada", cmd("local-contract")],
    ["Factura de venta, XML, póliza y conciliación", cmd("local-sale")],
  ];
  for (const [action, label] of [["receipt", "Cobro"], ["rep", "REP"], ["cancel", "Cancelación del REP"]]) {
    stages.push([label + " en LibreCarga", cmd("local-collection", action)]);
    stages.push(["Revisión de " + label + " en LibrePaq", cmd("local-review-collection", action)]);
  }
  stages.push(["Gasto extranjero sin XML, PDF privado, aprobación y acuse", cmd("local-foreign")]);
  stages.push(["Integridad, aislamiento y reenvío del PDF extranjero", cmd("local-foreign-integrity")]);
  stages.push(["Cancelación confirmada, UUID y reversión", cmd("local-regression")]);
  stages.push(["Cierre sin desembolso en MXN y USD", ["bun", "scripts/puente/local-adjustment.mjs"]]);
  stages.push(["Redondeo y reenvío de pagos retroactivos", ["bun", "scripts/puente/local-rounding.mjs"]]);
  stages.push(["Última parcialidad de 0.29 USD a 18.50", ["bun", "scripts/puente/local-rounding.mjs","--last-cent"]]);
  stages.push(["Empresa independiente tras sincronizar otra empresa", cmd("local-independent")]);
  if (direct) stages.push(["Replay directo en dos PostgreSQL nuevos", cmd("local-replay-direct", "--run")]);
  return stages;
}

function parse(args) {
  let mode, out, direct = false;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--plan" || arg === "--run") {
      if (mode) throw new Error(help);
      mode = arg;
    } else if (arg === "--direct") direct = true;
    else if (arg === "--out" && args[i + 1] && !args[i + 1].startsWith("--") && !out) out = args[++i];
    else throw new Error(help);
  }
  return { run: mode === "--run", out, direct };
}

function requireFreshLab() {
  if (process.env.PUENTE_DIRECT_REPLAY_ID) throw new Error("El replay con UUID se ejecuta con local-replay-direct.mjs.");
  assertLocalDocker();
  const result = spawnSync("docker", ["ps", "-a", "--format", "{{.Names}}"], { encoding: "utf8" });
  if (result.status !== 0) throw new Error("Docker local no responde.");
  const existing = result.stdout.split(/\r?\n/).filter(name => /^pc-(lc|lp)-(db|auth|rest|storage|edge|gateway)$/.test(name));
  if (existing.length) throw new Error("Se requiere un laboratorio limpio. Nombres en uso: " + existing.join(", "));
}

function version(workdir) {
  const result = spawnSync("git", ["rev-parse", "HEAD"], { cwd: workdir, encoding: "utf8" });
  if (result.status !== 0) throw new Error("No se pudo determinar la revisión de " + workdir);
  return result.stdout.trim();
}

export function fingerprints(stdout) {
  return Object.fromEntries([...stdout.matchAll(/^HUELLA_MIGRACIONES (lc|lp) (\d+) ([a-f0-9]{64})\r?$/gm)]
    .map(([, key, count, digest]) => [key, { archivos: Number(count), sha256: digest }]));
}

function runChecks(stages, out) {
  requireFreshLab();
  for (const [, command] of stages) {
    const file = command.find(arg => arg.startsWith("scripts/"));
    if (!fs.existsSync(path.join(root, file))) throw new Error("Falta el ejecutor " + file);
  }
  const commits = { libreCarga: version(root), librePaq: version(paq) };
  const scripts = Object.fromEntries(fs.readdirSync(dir).filter(name => /\.(mjs|ts)$/.test(name))
    .sort().map(name => [name, sha(fs.readFileSync(path.join(dir, name)))]));
  let target;
  if (out) {
    target = path.resolve(out);
    fs.mkdirSync(target);
  } else target = fs.mkdtempSync(path.join(os.tmpdir(), "puente-evidencia-"));
  console.log("Evidencia de la ejecución:", target);
  const entries = stages.map(([nombre, comando]) => ({ nombre, comando, estado: "pendiente" }));
  const report = { inicio: new Date().toISOString(), commits, scripts, etapas: entries };
  const manifest = path.join(target, "resultado.json");
  const save = () => {
    fs.writeFileSync(manifest + ".tmp", JSON.stringify(report, null, 2) + "\n", "utf8");
    // Windows puede retener el archivo unos milisegundos durante una lectura simultánea.
    // Conservar el reemplazo atómico y propagar cualquier bloqueo persistente.
    for (let attempt = 0; ; attempt++) {
      try {
        fs.renameSync(manifest + ".tmp", manifest);
        break;
      } catch (error) {
        if (process.platform !== "win32" || !["EPERM", "EBUSY"].includes(error.code) || attempt >= 10) throw error;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
      }
    }
  };
  save();
  const forward = {};
  for (const entry of entries) {
    console.log(entry.nombre);
    const [executable, ...args] = entry.comando;
    entry.inicio = new Date().toISOString();
    entry.estado = "en curso";
    save();
    const result = spawnSync(executable === "node" ? process.execPath : executable, args, {
      cwd: root, windowsHide: true, maxBuffer: 32 * 1024 * 1024,
    });
    entry.fin = new Date().toISOString();
    entry.duracionMs = Date.parse(entry.fin) - Date.parse(entry.inicio);
    entry.codigo = result.status;
    entry.senal = result.signal;
    entry.errorEjecucion = result.error?.code;
    entry.stdoutSha256 = sha(result.stdout || "");
    entry.stderrSha256 = sha(result.stderr || "");
    entry.estado = result.status === 0 ? "aprobado" : "fallido";
    const ledgers = fingerprints((result.stdout || "").toString("utf8"));
    if (Object.keys(ledgers).length) entry.historiales = ledgers;
    if (args[0].endsWith("/local-replay.mjs") && !args.includes("--base")) {
      if (!ledgers[args[1]]) entry.estado = "fallido";
      else forward[args[1]] = ledgers[args[1]];
    }
    if (args[0].endsWith("/local-replay-direct.mjs") && entry.estado === "aprobado") {
      entry.coincideConActualizacion = ["lc", "lp"].every(key =>
        ledgers[key]?.sha256 && ledgers[key].sha256 === forward[key]?.sha256 && ledgers[key].archivos === forward[key]?.archivos);
      if (!entry.coincideConActualizacion) entry.estado = "fallido";
    }
    // Las salidas de error pueden incluir cabeceras o filas en aserciones; el informe conserva sólo sus huellas.
    console.log(entry.estado, entry.duracionMs + " ms");
    if (entry.estado === "fallido") {
      process.exitCode = 1;
      break;
    }
    save();
  }
  report.fin = new Date().toISOString();
  report.estado = entries.every(entry => entry.estado === "aprobado") ? "aprobado" : "fallido";
  save();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.slice(2).includes("--help")) {
    console.log(help);
  } else {
    const { run, out, direct } = parse(process.argv.slice(2));
    const stages = checks(direct);
    if (run) runChecks(stages, out);
    else {
      console.log("Plan sin ejecución. Antes de ejecutar, inicia local-loopback.mjs en otra terminal.");
      for (const [name, command] of stages) console.log(name + "\n  " + command.join(" "));
    }
  }
}
