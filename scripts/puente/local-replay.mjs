import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import os from "node:os";
import { pathToFileURL } from "node:url";
import { containerName, root, paq, sql, docker } from "./local-docker.mjs";
const baseOnly = process.argv.includes("--base");
const baseRefs = {lc:"5a6474a1126dda1837f3a6df1dd78325379a9743",lp:"9fbf7b1ba2259c624c7633b20dfb9cc284f72f9a"};

function lines(file) { return fs.readFileSync(file, "utf8").split(/\r?\n/).filter(Boolean); }
function orderedLc() {
  const base = path.join(root, "supabase/schema/squash");
  const included = new Set([...lines(path.join(base,"included.txt")), ...lines(path.join(base,"data-only.txt"))]);
  const migrations = fs.readdirSync(path.join(root,"supabase/migrations")).filter(n => n.endsWith(".sql") && !included.has(n)).sort();
  // En desarrollo se puede verificar la base commiteada aun si una migración
  // posterior está siendo editada. Su manifiesto y fuentes se leen del mismo SHA.
  let list;
  if (baseOnly) {
    const snapshot = fs.mkdtempSync(path.join(os.tmpdir(), "puente-lc-base-"));
    try {
      const tar = path.join(snapshot,"base.tar");
      execFileSync("git", ["archive", "--format=tar", "--output=" + tar, baseRefs.lc, "scripts/ci/drizzle-history", "drizzle/migrations", "drizzle/replay.json", "supabase/migrations"], { cwd:root });
      execFileSync("tar", ["-xf",tar,"-C",snapshot]);
      list = execFileSync(process.execPath, ["scripts/ci/drizzle-history/control.mjs", "list"], {cwd:snapshot,encoding:"utf8"}).trim().split(/\r?\n/);
      // La base de crédito aún no tenía copia en el manifiesto de CI.
      // Verificar la copia contra ese commit antes de probar la actualización.
      const credit = "0156_credito_saldo_redondeo_centavos.sql";
      const mirror = "scripts/ci/drizzle-history/" + credit;
      const normalize = file => fs.readFileSync(file, "utf8").replaceAll("\r\n", "\n");
      if (normalize(path.join(snapshot, "drizzle/migrations", credit)) !== normalize(path.join(root, mirror))) {
        throw Error("El SQL de crédito 0156 no coincide con la base de LibreCarga");
      }
      if (!list.includes(mirror)) list.push(mirror);
    } finally { fs.rmSync(snapshot,{recursive:true,force:true}); }
  } else {
    list = execFileSync(process.execPath, ["scripts/ci/drizzle-history/control.mjs", "list"], {cwd:root,encoding:"utf8"}).trim().split(/\r?\n/);
  }
  return ["supabase/schema/squash/baseline_squash_v13_821_0.sql", ...migrations.map(n=>"supabase/migrations/" + n), ...list];
}
export function replay(key) {
  const source = key === "lc" ? root : paq;
  const lpBase = () => execFileSync("git",["ls-tree","-r","--name-only",baseRefs.lp,"supabase/migrations"],{cwd:paq,encoding:"utf8"}).trim().split(/\r?\n/);
  const files = key === "lc" ? orderedLc() : baseOnly ? lpBase() : fs.readdirSync(path.join(paq,"supabase/migrations")).filter(n=>n.endsWith(".sql")).sort().map(n=>"supabase/migrations/"+n);
  if (key === "lp") history.checkVersions(files);
  if (process.argv.includes("--before-mcp-investigation")) {
    const boundary = files.indexOf("supabase/migrations/20261230000111_lp_mcp_corte.sql");
    if (key !== "lp" || baseOnly || boundary < 242 || !files[241]?.endsWith("/20261230000103_lp_rep_documental.sql")) {
      throw Error("La actualización MCP necesita el límite anterior a 111 de LibrePaq");
    }
    files.splice(boundary);
  }
  if (key === "lc") {
    sql(key, "CREATE EXTENSION IF NOT EXISTS pg_cron; CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions; CREATE EXTENSION IF NOT EXISTS pgmq;");
    // El squash incluye GRANTs individuales y sus migraciones posteriores validan
    // el grantor y ACL exactos. Una imagen Supabase nueva agrega GRANTs por defecto
    // a objetos futuros en public. Se parte de los defaults del replay de LibreCarga.
    sql(key, ["TABLES","SEQUENCES","FUNCTIONS"].map(kind =>
      "ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON " +
      kind + " FROM anon,authenticated,service_role;").join("\n"));
  } else {
    // Registro que normalmente crea la CLI de Supabase en un proyecto nuevo.
    sql(key, "CREATE SCHEMA IF NOT EXISTS supabase_migrations; CREATE TABLE IF NOT EXISTS supabase_migrations.schema_migrations(version text PRIMARY KEY, name text, statements text[]);");
  }
  sql(key, "CREATE SCHEMA IF NOT EXISTS puente_test; CREATE TABLE IF NOT EXISTS puente_test.migrations(file text PRIMARY KEY, sha text NOT NULL); GRANT USAGE ON SCHEMA puente_test TO postgres; GRANT INSERT, SELECT ON puente_test.migrations TO postgres;");
  const done = new Map(sql(key,"SELECT file||'|'||sha FROM puente_test.migrations").split("\n").filter(Boolean).map(s=>s.split("|")));
  const chunks = [];
  for (const file of files) {
    if (!/^[\w./-]+$/.test(file)) throw Error("Ruta de migración inesperada");
    let body = fs.readFileSync(path.join(source,file),"utf8").replace(/^\uFEFF/,"").replaceAll("\r\n","\n");
    const sha = createHash("sha256").update(body).digest("hex");
    if (done.has(file)) {
      if (done.get(file)!==sha) throw Error("Migración aplicada con huella diferente: "+file);
      continue;
    }
    let pre = "";
    if (key === "lc" && file.includes("baseline_squash_")) {
      // El squash de CI llama pgcrypto en public; la imagen Supabase lo instala en extensions.
      pre = "CREATE OR REPLACE FUNCTION public.gen_random_bytes(integer) RETURNS bytea LANGUAGE sql VOLATILE STRICT AS 'SELECT extensions.gen_random_bytes($1)';";
    }
    if (key === "lp") ({ pre, body } = history.prepareMigration(file, body));
    chunks.push("\\echo APLICANDO " + file + "\nBEGIN;\n" + pre + "\n" + body + "\nINSERT INTO puente_test.migrations VALUES ('" + file + "','" + sha + "');\nCOMMIT;");
  }
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "puente-replay-"));
  const script = path.join(temp, "replay.sql");
  let applied;
  try {
    fs.writeFileSync(script, "SET client_min_messages TO warning;\n" + (key === "lc" ? "SET ROLE postgres;\n" : "") + chunks.join("\n") + "\nNOTIFY pgrst, 'reload schema';");
    docker(["cp", script, containerName(key, "db") + ":/tmp/puente-replay.sql"]);
    applied = docker(["exec", containerName(key, "db"), "psql", "-U", key === "lc" ? "postgres" : "supabase_admin", "-d", "postgres",
      "-XqAt", "-v", "ON_ERROR_STOP=1", "-f", "/tmp/puente-replay.sql"]).stdout;
  } finally {
    fs.unlinkSync(script); fs.rmdirSync(temp);
  }
  console.log(key, "migraciones verificadas:", files.length, "aplicadas ahora:", chunks.length, applied.split("\n").at(-1));
  const ledger = sql(key, 'SELECT file || chr(9) || sha FROM puente_test.migrations ORDER BY file COLLATE "C"');
  console.log("HUELLA_MIGRACIONES", key, files.length, createHash("sha256").update(ledger).digest("hex"));
}
const key = process.argv[2]; if (!["lc","lp"].includes(key)) throw Error("Usa lc o lp");
const history = key === "lp" ? await import(pathToFileURL(path.join(paq, "scripts/ci/librecarga-history.mjs"))) : null;
replay(key);
