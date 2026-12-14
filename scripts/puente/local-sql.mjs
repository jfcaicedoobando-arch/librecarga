import {verified} from "./evidence-case.mjs";
import path from "node:path";
import { readdirSync } from "node:fs";
import assert from "node:assert/strict";
import { containerName, root, paq, docker } from "./local-docker.mjs";
const keys = process.argv.length > 2 ? process.argv.slice(2) : ["lc", "lp"];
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
for (const [key,repo,file] of suites) {
  const container=containerName(key,"db");
  docker(["cp",path.join(repo,"supabase/tests",file),container+":/tmp/"+file]);
  const log=docker(["exec",container,"psql","-U",key==="lp"?"supabase_admin":"postgres","-d","postgres","-X","-v","ON_ERROR_STOP=1","-f","/tmp/"+file]);
  assert.equal(log.stdout.trim().split(/\r?\n/).at(-1), "ROLLBACK", file);
  if (!process.env.PUENTE_DIRECT_REPLAY_ID) {
    for(const match of log.stderr.matchAll(/PUENTE_OK (H\d{2})/g)) verified(match[1]);
  }
  console.log(key,file,"ejecutado con ROLLBACK.");
}
