// Ejecutar con la misma empresa sintética después de las rondas 19 y 17.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { paq, root, sql } from "../local-docker.mjs";
import { checkNetwork } from "../browser/apps.mjs";

checkNetwork();
for (const key of ["lc", "lp"]) {
  assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
  assert.equal(sql(key, "SHOW server_version_num").slice(0, 2), "17");
}
const cases = [
  ["aplicacion", [1]],
  ["devolucion", [1]],
  ["cartera", [2, 8]],
  ["bancos-agrupados", [3]],
  ["bancos", [4]],
  ["baja-sin-acuse", [5]],
  ["traspaso", [5]],
  ["reconexion", [6]],
  ["embarque", [7]],
  ["apertura", [9]],
  ["cierre", [10]],
  ["banco-vacio", [11]],
  ["historial", [12], true],
  ["segmentos", [13, 15], true],
  ["rep", [14]],
  ["independiente", []],
  ["independiente-ui", [], true],
];
const dir = path.join(root, "test-results", "puente-regresion15");
mkdirSync(dir, { recursive: true });
const head = (cwd) =>
  execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true }).trim();
const report = { estado: "en curso", bases: { lc: head(root), lp: head(paq) }, pruebas: [] };
const save = () => writeFileSync(path.join(dir, "resultado.json"), JSON.stringify(report, null, 2) + "\n");
save();
for (const [name, numbers, browser] of cases) {
  const ids = numbers.map((n) => "AF-" + String(n).padStart(2, "0"));
  const row = { nombre: name, ids, estado: "en curso" };
  report.pruebas.push(row);
  try {
    const script = fileURLToPath(new URL(name + ".mjs", import.meta.url));
    execFileSync(browser ? process.execPath : "bun", [script], {
      cwd: root,
      windowsHide: true,
      timeout: 180000,
    });
    row.estado = "aprobado";
    console.log(name, ids.join(" "), "OK");
  } catch (err) {
    report.estado = row.estado = "fallido";
    throw err;
  } finally {
    save();
  }
}
const ids = new Set(report.pruebas.flatMap((p) => p.ids));
assert.equal(ids.size, 15);
report.estado = "aprobado";
save();
console.log("AF-01 a AF-15 y empresa independiente comprobados.");
