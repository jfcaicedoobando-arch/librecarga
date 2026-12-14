// Requiere los dos árboles hermanos y el diario de demostración ya poblado.
// Ejecutar en serie. Varios recorridos comparten el mismo embarque de referencia.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { paq, root, sql } from "../local-docker.mjs";
import { checkNetwork } from "../browser/apps.mjs";
import { address } from "../local-fixtures.mjs";
checkNetwork();
const digest = (s) => createHash("sha256").update(s).digest("hex");
const base = path.join(root, "scripts/puente/regresion17");
const output = path.join(root, "test-results/puente-regresion17");
mkdirSync(output, { recursive: true });
const head = (cwd) =>
  execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true }).trim();
const report = { inicio: new Date().toISOString(), bases: { lc: head(root), lp: head(paq) },
  estado: "en curso", migraciones: {}, pruebas: [] };
const save = () => writeFileSync(path.join(output, "resultado.json"), JSON.stringify(report, null, 2) + "\n");
for (
  const [key, repo, files] of [
    ["lc", root, ["scripts/ci/drizzle-history/0172_librepaq_integridad_contable.sql"]],
    ["lp", paq, [
      "supabase/migrations/20261227000020_librecarga_integridad.sql",
      "supabase/migrations/20261227000021_librecarga_concepto.sql",
    ]],
  ]
) {
  assert.equal(await (await fetch(address(key) + "/health", { redirect: "error" })).text(), "puente-local-" + key);
  assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
  for (const file of files) {
    const fingerprint = digest(readFileSync(path.join(repo, file), "utf8").replaceAll("\r", ""));
    assert.equal(sql(key, "SELECT sha FROM puente_test.migrations WHERE file='" + file + "'"), fingerprint);
    report.migraciones[file] = fingerprint;
  }
}
const cases = [
  ["diario", [1, 2, 16]],
  ["inversa", [1]],
  ["extranjero", [3, 10, 11]],
  ["borrador", [4]],
  ["apertura", [5, 6]],
  ["comisiones", [7]],
  ["anticipos", [8, 12]],
  ["traspasos", [9]],
  ["bajas", [9]],
  ["pue", [13]],
  ["dta", [14]],
  ["desglose", [15]],
  ["pagos", []],
  ["http", [1, 2, 17]],
];
save();
for (const [name, ids] of cases) {
  const script = path.join(base, name + ".mjs");
  const row = {
    name,
    ids: ids.map((x) => "A" + String(x).padStart(2, "0")),
    estado: "en curso",
    sha256: digest(readFileSync(script)),
  };
  report.pruebas.push(row);
  try {
    const args = name === "http" ? [path.join(base, "../regresion19/recorrido.mjs"), "--integridad"] : [script];
    const result = execFileSync("bun", args, { cwd: root, encoding: "utf8", windowsHide: true, timeout: 180000 });
    if (name === "http") {
      assert.match(result, /A02\. Edición en navegador/);
      assert.match(result, /A01 y A17/);
    }
    writeFileSync(path.join(output, name + ".log"), result);
    row.estado = "aprobada";
    console.log(name, row.ids.join(" "), "OK");
  } catch (err) {
    row.estado = "fallida";
    report.estado = "fallido";
    throw err;
  } finally {
    save();
  }
}
assert.equal(new Set(report.pruebas.flatMap((row) => row.ids)).size, 17);
report.estado = "aprobado";
report.fin = new Date().toISOString();
save();
