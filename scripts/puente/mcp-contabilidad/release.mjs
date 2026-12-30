import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { root, paq, sql } from "../local-docker.mjs";
import { out } from "../browser/apps.mjs";
import { sha } from "./state.mjs";

export const modes = ["limpia", "actualizacion"];
export const mode = process.env.MCP60_INSTALL ?? "desarrollo";
assert.ok([...modes, "desarrollo"].includes(mode));
export const official = modes.includes(mode);
export const base103 = "bcff7a172527b39d0746d2c25a91aa7be1594d102096014f52936cc3d7ac46a7";
export function migrations(key) {
  const rows = sql(key, 'SELECT file||chr(9)||sha FROM puente_test.migrations ORDER BY file COLLATE "C"');
  return { count: rows.split("\n").length, hash: sha(rows) };
}
export function revision(cwd) {
  const git = (...a) => execFileSync("git", a, { cwd, encoding: "utf8" }).trim();
  if (official) {
    assert.equal(git("status", "--porcelain", "--untracked-files=all"), "", "Cambios sin registrar");
    assert.deepEqual(
      readdirSync(cwd).filter((f) => /^\.env($|\.)/.test(f) && !f.endsWith(".example")),
      [],
    );
    assert.equal(process.env.TZ, "America/Mexico_City");
    assert.ok(!process.env.MCP60_DIAGNOSTIC);
  }
  return { commit: git("rev-parse", "HEAD"), tree: git("rev-parse", "HEAD^{tree}") };
}
export function release() {
  return {
    lp: { ...revision(paq), migrations: migrations("lp") },
    lc: { ...revision(root), migrations: migrations("lc") },
    bundle: sha(readFileSync(join(out, "rep", "mcp-librepaq.mjs"), "utf8")),
    matrix: sha(readFileSync(new URL("matrix.json", import.meta.url), "utf8")),
    variants: sha(readFileSync(new URL("controls.json", import.meta.url), "utf8")),
  };
}
export function takeInstallation() {
  const rows = ["lp", "lc"].map((k) =>
    JSON.parse(sql(k, `UPDATE puente_test.mcp_install SET used=true WHERE NOT used RETURNING evidence`)),
  );
  assert.deepEqual(rows[0], rows[1], "Las bases no son de la misma instalación");
  assert.equal(rows[0].mode, mode);
  assert.deepEqual(rows[0].release, release());
  return rows[0];
}
