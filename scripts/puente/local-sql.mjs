import {verified} from "./evidence-case.mjs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { containerName, root, paq, docker } from "./local-docker.mjs";

const keys = process.argv.length > 2 ? process.argv.slice(2) : ["lc", "lp"];
// La evidencia H01–H13 usa un archivo compartido y conserva el recorrido original.
if (process.argv.length === 2 && !process.env.PUENTE_CASES) {
  const run = promisify(execFile);
  const results = await Promise.allSettled(keys.map(key =>
    run(process.execPath, [process.argv[1], key], { windowsHide: true })));
  for (const result of results) {
    if (result.status === "rejected") throw result.reason;
    process.stdout.write(result.value.stdout);
    process.stderr.write(result.value.stderr);
  }
} else {
  const suites = keys.flatMap(key => {
    assert.ok(["lc", "lp"].includes(key), "Destino SQL desconocido");
    const repo = key === "lc" ? root : paq;
    const pattern = key === "lc" ? /^librepaq_[a-z0-9_]+\.sql$/ : /^librecarga-[a-z0-9-]+\.sql$/;
    const files = readdirSync(path.join(repo, "supabase/tests")).filter(f => pattern.test(f)).sort();
    assert.ok(files.length, "No se encontraron pruebas SQL para " + key);
    if (key === "lc") {
      for (const required of ["librepaq_cierre_origen.sql", "librepaq_apertura.sql", "librepaq_fuentes.sql", "librepaq_rep_lote.sql"]) {
        assert.ok(files.includes(required), "Falta la prueba " + required);
      }
    }
    return files.map(file => [key, repo, file]);
  });
  for (const [key, repo, file] of suites) {
    const input = readFileSync(path.join(repo, "supabase/tests", file));
    const role = key === "lp" ? "supabase_admin" : "postgres";
    let log;
    try {
      log = docker(["exec", "-i", containerName(key, "db"), "psql", "-U", role,
        "-d", "postgres", "-X", "-v", "ON_ERROR_STOP=1", "-f", "-"], { input });
    } catch (cause) {
      throw new Error(`Error al ejecutar ${file}`, { cause });
    }
    assert.equal(log.stdout.trim().split(/\r?\n/).at(-1), "ROLLBACK", file);
    if (!process.env.PUENTE_DIRECT_REPLAY_ID) {
      for(const match of log.stderr.matchAll(/PUENTE_OK (H\d{2})/g)) verified(match[1]);
    }
    console.log(key,file,"ejecutado con ROLLBACK.");
  }
}
