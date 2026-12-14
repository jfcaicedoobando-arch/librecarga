// Requiere el laboratorio aislado completo de local-evidence.mjs.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build, checkNetwork, out, url } from "./apps.mjs";
import { paq, root, sql } from "../local-docker.mjs";
import { address, fixture } from "../local-fixtures.mjs";

const dir = path.dirname(fileURLToPath(import.meta.url));
const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");
const version = (cwd) =>
  execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", windowsHide: true }).trim();
assert.ok(
  ["--run", "--built"].includes(process.argv[2]),
  "Usa --run para compilar o --built para reutilizar el build de prueba",
);
checkNetwork();
for (const key of ["lc", "lp"]) {
  assert.equal(
    await (await fetch(address(key) + "/health", { redirect: "error" })).text(),
    "puente-local-" + key,
  );
  assert.equal(sql(key, "SHOW cron.launch_active_jobs"), "off");
}
assert.equal(
  sql(
    "lp",
    "SELECT count(*) FROM companies WHERE id IN ('pc_empresa_a','pc_empresa_b','pc_sin_integraciones')",
  ),
  "3",
);
assert.equal(
  sql(
    "lc",
    "SELECT count(*) FROM puente_test.migrations WHERE file LIKE '%0171_librepaq_centavo_anticipo.sql'",
  ),
  "1",
);
assert.equal(sql("lp", "SELECT count(*) FROM puente_test.migrations WHERE file LIKE '%20261227000019_librecarga_pago_comision.sql'"), "1");
assert.equal(sql("lc", "SELECT state FROM lp_connections WHERE org='" + fixture.org + "'"), "active");
assert.equal(sql("lc", "SELECT state FROM lp_connections WHERE org='" + fixture.otherOrg + "'"), "revoked");
assert.equal(sql("lp", "SELECT librecarga_enabled FROM companies WHERE id='pc_empresa_b'"), "f");
if (process.argv[2] === "--run") { for (const key of ["lc", "lp"]) build(key); }
sql(
  "lc",
  `UPDATE public.organizations SET onboarding_completado=true
 WHERE id IN ('${fixture.org}','${fixture.otherOrg}') AND nombre IN ('Puente Aislado A','Puente Aislado B')
 AND onboarding_completado IS FALSE`,
);
const journal = () => Number(sql("lp", "SELECT count(*) FROM polizas WHERE company_id='pc_empresa_a'"));
const summary = {
  inicio: new Date().toISOString(),
  commits: { libreCarga: version(root), librePaq: version(paq) },
  sitios: [url("lc"), url("lp")],
  scripts: {},
  pruebas: [],
  polizasAntes: journal(),
};
for (const name of fs.readdirSync(dir).filter((s) => /\.(ts|mjs)$/.test(s)).sort()) {
  summary.scripts[name] = sha(fs.readFileSync(path.join(dir, name)));
}
const result = path.join(out, "resultado.json");
const save = () => fs.writeFileSync(result, JSON.stringify(summary, null, 2) + "\n");
for (const name of ["link", "foreign", "foreign", "isolation", "reconcile"]) {
  console.log("Navegador", name);
  const step = { nombre: name, estado: "en curso" };
  summary.pruebas.push(step);
  save();
  try {
    const log = execFileSync(process.execPath, [path.join(dir, name + ".mjs")], {
      cwd: root,
      windowsHide: true,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "inherit"],
    }).trim();
    console.log(log);
    step.estado = "aprobado";
    step.detalle = log.split(/\r?\n/);
  } catch (error) {
    step.estado = "fallido";
    save();
    throw error;
  }
}
summary.polizasDespues = journal();
assert.equal(summary.polizasDespues - summary.polizasAntes, 2);
summary.fin = new Date().toISOString();
summary.estado = "aprobado";
save();
console.log("Aprobado", result);
