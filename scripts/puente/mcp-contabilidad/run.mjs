import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve, join } from "node:path";
import os from "node:os";
import { runLocal } from "../browser/driver.mjs";
import { out } from "../browser/apps.mjs";
import { mode, official, release, takeInstallation } from "./release.mjs";
import { onlyLocal } from "./lab.mjs";
import { establish, finish, sha, snapshot, reset } from "./state.mjs";
import { startEdge } from "./edge.mjs";
import { validateLabels } from "./variants.mjs";
import { registry, Scenario } from "./scenario.mjs";

const matrix = JSON.parse(readFileSync(new URL("matrix.json", import.meta.url), "utf8"));
const ids = Object.keys(matrix);
assert.equal(ids.length, 60);
const chosen = process.argv.slice(2);
const selection = chosen.length
  ? chosen.flatMap((id) => (id.length === 1 ? ids.filter((x) => x.startsWith(id)) : [id]))
  : ids;
assert.ok(
  selection.length > 0 &&
    new Set(selection).size === selection.length &&
    selection.every((id) => ids.includes(id)),
  "Selección inválida",
);
for (const file of ["access", "investigation", "financial", "audit", "workflows", "resilience"]) {
  const src = new URL(file + ".mjs", import.meta.url);
  await import(src);
}
assert.deepEqual([...registry.keys()].sort(), [...ids].sort(), "Matriz incompleta");
if (official) assert.equal(chosen.length, 0, "La entrega requiere los 60 escenarios");
const timestamp = new Date().toISOString().replace(/\D/g, "");
const output = resolve(out, "contabilidad", timestamp);
mkdirSync(output, { recursive: true });
function scrub(value) {
  return String(value).replace(
    /(?:lp|lc)_mcp_[a-f0-9]{64}|eyJ[\w-]+\.[\w-]+\.[\w-]+|Bearer\s+\S+/gi,
    "[oculto]",
  );
}
const stats = { salidas: 0, downloads: 0, blocked: [] };
const observer = {
  blocked(origin) {
    stats.salidas++;
    stats.blocked.push(origin);
  },
  download() {
    stats.downloads++;
  },
};
const meta = {
  start: new Date().toISOString(),
  node: process.version,
  mode,
  seed: "contabilidad-v1",
  rules: "1.0",
  zone: "America/Mexico_City",
  machine: {
    cpu: os.cpus()[0].model,
    available: os.availableParallelism(),
    memory: os.totalmem(),
  },
};
const suite = { meta, selection, planned: 60, passed: [], failed: [], pending: [...selection], stats };
function save(file, obj) {
  writeFileSync(join(output, file + ".json"), JSON.stringify(obj, null, 2) + "\n");
}
console.log("Evidencia", output);
await onlyLocal();
Object.assign(meta, release());
if (official) suite.installation = takeInstallation();
save("suite", suite);
const edge = await startEdge(stats);
edge.stats = stats;
let grants,
  original,
  stop = false;
async function execute(open) {
  for (const id of selection) {
    const report = {
      id,
      meta,
      ...matrix[id],
      calls: [],
      responses: [],
      snapshots: [],
      images: [],
      status: "failed",
    };
    const start = performance.now();
    const t = new Scenario(report, edge, grants, open, output);
    try {
      await t.start();
      await registry.get(id)(t);
      if (id.startsWith("H")) await validateLabels(t, id);
      t.verify();
      assert.equal(stats.salidas, 0, "Intento de salida " + stats.blocked.join(","));
      assert.equal(stats.downloads, 0, "Descarga inesperada");
      assert.ok(report.snapshots.length && report.snapshots.every((s) => s.after), "Falta verificar efectos");
      assert.ok(report.calls.length, "Falta cliente MCP");
      report.fingerprint = sha(
        report.calls
          .map(({ role, name, args, status, hash }) => JSON.stringify({ role, name, args, status, hash }))
          .sort(),
      );
      report.status = "passed";
      suite.passed.push(id);
    } catch (error) {
      report.error = scrub(error.stack ?? error).slice(0, 2200);
      if (report.screenError) report.screenError = JSON.parse(scrub(JSON.stringify(report.screenError)));
      suite.failed.push(id);
      if (t.before) {
        try {
          t.verify();
        } catch (guard) {
          stop = true;
          report.effects = scrub(guard).slice(0, 1000);
        }
      }
    } finally {
      report.ms = Math.round(performance.now() - start);
      const content = JSON.stringify(report.responses);
      assert.equal(scrub(content), content, "La evidencia no se puede guardar");
      report.responseHash = sha(content);
      writeFileSync(join(output, id + ".json.gz"), gzipSync(content));
      delete report.responses;
      suite.pending.shift();
      save(id, report);
      save("suite", suite);
      console.log(id, report.status, report.ms + "ms", report.calls.length + " consultas");
      if (report.error) console.error(report.error, report.screenError ?? "", report.effects ?? "");
    }
    if (
      report.status !== "passed" &&
      (!chosen.length || report.effects || stats.salidas || !process.env.MCP60_DIAGNOSTIC)
    )
      break;
  }
}
try {
  grants = await establish(edge);
  original = snapshot();
  suite.before = original;
  if (
    selection.some((id) => ["A03", "A05", "A06", "I11", "F01", "F06", "F12", "X01", "X02", "X07"].includes(id))
  )
    await runLocal(execute, observer);
  else await execute(null);
  assert.ok(!stop && !stats.salidas && !stats.downloads, "Laboratorio suspendido. Reconstruye ambas bases.");
  reset();
  suite.after = snapshot();
  assert.deepEqual(suite.after, original, "No se restauró la semilla");
  await finish(grants);
  suite.restored = true;
  if (official) assert.deepEqual(suite.installation.release, release());
  suite.complete = ids.every((id) => suite.passed.includes(id));
} catch (error) {
  suite.fatal = scrub(error.stack ?? error).slice(0, 2200);
  console.error(suite.fatal);
  process.exitCode = 1;
} finally {
  edge.stop();
  suite.finished = new Date().toISOString();
  save("suite", suite);
}
console.log(
  suite.passed.length + "/" + selection.length,
  "aprobadas",
  suite.failed.length,
  "fallidas",
  suite.pending.length,
  "pendientes",
);
if (suite.passed.length !== selection.length || !suite.restored || stats.salidas || stats.downloads)
  process.exitCode = 1;
