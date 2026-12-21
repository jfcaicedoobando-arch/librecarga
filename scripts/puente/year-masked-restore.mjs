import assert from "node:assert/strict";
import { containerName, docker, sql } from "./local-docker.mjs";
import { labOnly } from "./year-masked-source.mjs";

// No host paths or production DSN. The dumps live inside the ephemeral containers.
export function withRestoredDatabase(key, company, work) {
  labOnly();
  assert.ok(key === "lc" || key === "lp");
  const db = company.replace("-", "_");
  assert.match(db, /^batch_[a-f0-9]{8}_[a-f0-9]{3}$/);
  const archivePath = "/tmp/" + db + ".pgd";
  const pg = (tool, ...args) => docker(["exec", containerName(key, "db"), tool, "-U", "supabase_admin", ...args]);
  // pg_cron belongs only to the server's primary database. Schedulers are off.
  pg("pg_dump", "-Fc", "-f", archivePath, "--exclude-extension=pg_cron", "--exclude-schema=cron", "postgres");
  pg("createdb", "-T", "template0", db);
  try {
    pg("pg_restore", "-d", db, "--exit-on-error", archivePath);
    const query = (text) => sql(key, text, { db });
    assert.equal(query("SELECT current_database()"), db);
    const installed = "SELECT count(*) FROM puente_test.migrations";
    assert.equal(query(installed), sql(key, installed));
    return work(query);
  } finally {
    pg("dropdb", db);
  }
}
