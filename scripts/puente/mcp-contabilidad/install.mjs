// Una sola aceptación por par de bases desechables. No conecta a proyectos remotos.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { root, sql } from "../local-docker.mjs";
import { onlyLocal } from "./lab.mjs";
import { establish, finish, snapshot, sha } from "./state.mjs";
import { startEdge } from "./edge.mjs";
import { Scenario, FILE, normalize } from "./scenario.mjs";
import { catalog } from "./access.mjs";
import { uid } from "./fixtures.mjs";
import { mode, modes, release, base103 } from "./release.mjs";

assert.ok(modes.includes(mode), "Usa MCP60_INSTALL=limpia o actualizacion");
await onlyLocal();
for (const k of ["lp", "lc"]) {
  assert.equal(
    sql(k, "select to_regclass('puente_test.mcp_install') is null and to_regnamespace('mcp60') is null"),
    "t",
  );
}
const initial = release();
const evidence = { id: randomUUID(), mode, initial: initial.lp.migrations };
const installed = () => sql("lp", "select to_regprocedure('public.erp27_mcp_hash(text)') is not null");
if (mode === "actualizacion") {
  assert.equal(installed(), "f");
  const prefix = sql(
    "lp",
    'SELECT file||chr(9)||sha FROM puente_test.migrations ORDER BY file COLLATE "C" LIMIT 242',
  );
  assert.equal(sha(prefix), base103);
  assert.equal(
    sql(
      "lp",
      "SELECT count(*) FROM puente_test.migrations WHERE file >= 'supabase/migrations/20261230000111_'",
    ),
    "0",
  );
  const stats = { salidas: 0 };
  const edge = await startEdge(stats, true);
  try {
    const grants = await establish(edge);
    const report = { calls: [], snapshots: [] };
    const t = new Scenario(report, edge, grants);
    await t.start();
    t.seed();
    const original = snapshot();
    async function read() {
      catalog(t.client, false, false, true);
      catalog(await t.access("prepare"), true, false, true);
      const result = await t.client.read(FILE, { journalId: "G1" });
      assert.equal(result.documents[0].uuid, uid(3));
      return sha(normalize(result));
    }
    const before = await read();
    execFileSync(process.execPath, ["scripts/puente/local-replay.mjs", "lp"], { cwd: root, stdio: "inherit" });
    assert.equal(installed(), "t");
    assert.equal(
      sql(
        "lp",
        "SELECT count(*) FROM puente_test.migrations WHERE file BETWEEN 'supabase/migrations/20261230000111_' AND 'supabase/migrations/20261230000115_'",
      ),
      "4",
    );
    const after = await read();
    assert.equal(after, before);
    assert.deepEqual(snapshot(), original);
    t.verify();
    assert.equal(stats.salidas, 0);
    evidence.preservation = { before, after, inventory: report.snapshots[0] };
    await finish(grants);
  } finally {
    edge.stop();
  }
}
assert.equal(installed(), "t");
evidence.release = release();
assert.deepEqual(initial.lc, evidence.release.lc);
assert.equal(initial.lp.commit, evidence.release.lp.commit);
assert.equal(initial.bundle, evidence.release.bundle);
assert.ok(evidence.release.lp.migrations.count >= 246);
if (mode === "limpia") assert.deepEqual(initial, evidence.release);
for (const k of ["lp", "lc"]) {
  const data = JSON.stringify(evidence).replaceAll("'", "''");
  sql(
    k,
    `BEGIN; CREATE TABLE puente_test.mcp_install (used boolean DEFAULT false, evidence jsonb NOT NULL);
    INSERT INTO puente_test.mcp_install(evidence) VALUES('${data}'::jsonb);COMMIT;`,
  );
}
console.log(
  "Instalación verificada",
  mode,
  evidence.id,
  evidence.initial.count,
  "→",
  evidence.release.lp.migrations.count,
);
