// @vitest-environment node
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
const ci=readFileSync(".github/workflows/ci.yml","utf8");
const required={images:{result:"skipped"},"bridge-plan":{result:"success",outputs:{matrix:"[]"}},changes:{result:"success",outputs:{database:"false",edge:"false"}},evidence:{result:"success"},quality:{result:"success"},pdf:{result:"success"},lint:{result:"success"},tests:{result:"success"},secrets:{result:"success"},database:{result:"skipped"},edge:{result:"skipped"}};
const gate=(jobs:unknown)=>spawnSync(process.execPath,["scripts/ci/result.mjs"],{env:{...process.env,RESULTS:JSON.stringify(jobs)},encoding:"utf8"});
describe("single CI workflow",()=> {
  it("retires every previous wrapper and local action",()=> {
    expect(readdirSync(".github/workflows").filter(name=>/\.ya?ml$/.test(name)).sort())
      .toEqual(["ci-mirror.yml", "ci.yml", "nightly-full-verification.yml", "puente-contable.yml", "sentry-sourcemaps.yml"]);
    for(const name of ["setup-bun","setup-pg-client"]) expect(existsSync(`.github/actions/${name}/action.yml`)).toBe(false);
  });
  it("executes independent bridge checks in ordinary CI", () => {
    expect(readFileSync("scripts/ci/offline.sh", "utf8")).toContain("node --test scripts/puente/local-evidence.test.mjs");
    expect(readFileSync("scripts/ci/detect-areas.sh", "utf8")).toContain("^scripts/puente/");
    expect(ci).toContain("node scripts/puente/ci-images.mjs lc");
    expect(ci).toContain("node scripts/puente/local-replay-direct.mjs --run --lc");
    expect(ci).not.toContain("LIBREPAQ_CI_READ_TOKEN");
  });
  it("loads the real REP reader under Bun and rejects a mismatched Deno package version", () => {
    const result = spawnSync("bun", ["-e", `
      import assert from "node:assert/strict";
      import { getSource } from "./scripts/puente/rep-source.mjs";
      assert.equal(typeof getSource, "function");
      const spec = "npm:decimal.js@" + require("decimal.js/package.json").version;
      assert.equal((await import(spec)).Decimal, require("decimal.js").Decimal);
      await assert.rejects(import("npm:decimal.js@0.0.0"), { code: "ERR_ASSERTION" });
    `], { encoding: "utf8" });
    expect(result.status, result.stderr).toBe(0);
  });
  it("isolates nightly and manual two-repository runs and only publishes the CI summary", () => {
    const lab = readFileSync(".github/workflows/puente-contable.yml", "utf8");
    const triggers = lab.split(/^on:\r?\n/m)[1]?.split(/^\S/m)[0];
    expect(triggers?.match(/^ {2}[\w-]+:/gm)).toEqual(["  schedule:", "  workflow_dispatch:"]);
    expect(lab).toContain("if: github.ref == 'refs/heads/main'");
    expect(lab).toContain("contents: read");
    expect(lab).not.toMatch(/: write|pull_request_target|continue-on-error/);
    expect(lab.match(/actions\/checkout@/g)).toHaveLength(4);
    expect(lab.match(/persist-credentials: false/g)).toHaveLength(4);
    expect(lab).toContain("node control/scripts/ci/pull-image.mjs prepare both");
    expect(lab.match(/\^\[0-9a-f\]\{40\}\$/g)).toHaveLength(2);
    expect(lab).not.toContain("secrets.");
    expect(lab).toContain("PUENTE_CASES");
    expect(ci).toContain("puente-verify.mjs gate");
    for (const line of lab.split("\n").filter(line => line.includes("uses:"))) {
      expect(line).toMatch(/uses: [\w/-]+@[a-f0-9]{40}\s*$/);
    }
    const commands = ["browser/run.mjs --built", "browser/cutoffs.mjs", "regresion19/run.mjs",
      "regresion17/run.mjs", "regresion15/run.mjs", "admin/run.mjs", "ci-report.mjs"];
    let previous = lab.indexOf("node scripts/ci/puente-lab.mjs --direct");
    expect(previous).toBeGreaterThan(-1);
    for (const command of commands) {
      const index = lab.indexOf("node scripts/puente/" + command);
      expect(index).toBeGreaterThan(previous);
      previous = index;
    }
    expect(lab).toContain("path: LibreCarga/evidencia-puente/ci.json");
  });
  it("mantiene las lecturas opcionales y separadas del puente nocturno", () => {
    const lab = readFileSync(".github/workflows/puente-contable.yml", "utf8");
    expect(lab).toMatch(/validar_lecturas:[\s\S]*?type: boolean\s+required: false\s+default: false/);
    expect(lab).toContain(`inputs.validar_lecturas && '["puente","rep","fiscal","lecturas-a","lecturas-b"]' || '["puente"]'`);
    expect(lab).not.toContain("max-parallel:");
    expect(lab).toContain("fail-fast: true");
    expect(lab.match(/fetch-depth: .*matrix\.perfil == 'puente' && '0' \|\| '1'/g)).toHaveLength(2);
    expect(lab).toContain('repetir.mjs "${4#lecturas-}" "$5" "$6"');
    const comparacion = lab.split("  comparar:")[1];
    expect(comparacion).toContain("needs: laboratorio");
    expect(comparacion).toContain("if: github.ref == 'refs/heads/main' && inputs.validar_lecturas");
    expect(comparacion).toContain("pattern: acta-mcp-lecturas-?-${{ github.run_id }}-${{ github.run_attempt }}");
    expect(comparacion).toContain('repetir.mjs comparar "$LC_SHA" "$LP_SHA"');
    expect(comparacion).toContain("name: acta-mcp-lecturas-${{ github.run_id }}-${{ github.run_attempt }}");
    expect(lab).toContain("if: matrix.perfil != 'puente'");
    expect(lab).toContain("sudo unshare --net");
    expect(lab).toContain("env -i PATH=");
    expect(lab.match(/!\/\.env/g)).toHaveLength(2);
    expect(lab).toContain("scripts/puente/mcp-lectura/laboratorio.mjs");
  });
  it("shares one verified image batch and limits package writes to the main mirror", () => {
    const mirror = readFileSync(".github/workflows/ci-mirror.yml", "utf8");
    expect(mirror).toContain("branches: [main]");
    expect(mirror).toContain("if: github.ref == 'refs/heads/main'");
    expect(mirror).not.toMatch(/pull_request|secrets\.|continue-on-error/);
    expect(mirror.match(/packages: write/g)).toHaveLength(1);
    expect(mirror.split("  verify:")[1]).toContain("packages: read");
    expect(mirror).toContain("node scripts/ci/pull-image.mjs mirror both");
    expect(ci).toContain("packages: read");
    expect(ci).not.toContain("packages: write");
    expect(ci.match(/node scripts\/ci\/pull-image.mjs prepare/g)).toHaveLength(1);
    expect(ci).toContain("needs: [changes, images]");
    expect(ci).toContain("needs: [bridge-plan, images]");
    expect(ci.match(/pull-image.mjs offline (lc|both)/g)).toHaveLength(2);
  });
  it("keeps source map upload outside automatic CI and restricted to main", () => {
    const maps = readFileSync(".github/workflows/sentry-sourcemaps.yml", "utf8");
    const triggers = maps.split(/^on:\r?\n/m)[1]?.split(/^\S/m)[0];
    expect(triggers?.match(/^ {2}[\w-]+:/gm)).toEqual(["  workflow_dispatch:"]);
    expect(maps).toMatch(/^ {4}if: github\.ref == 'refs\/heads\/main'\s*$/m);
    expect(maps).not.toMatch(/actions\/upload-artifact|pull_request_target/);
  });
  it("uses read-only credentials and immutable external action references",()=> {
    expect(ci).toContain("contents: read");
    expect(ci).not.toMatch(/(?:contents|actions|pull-requests): write|pull_request_target|secrets\./);
    for(const line of ci.split("\n").filter(line=>line.includes("uses:") && line.trim() !== "uses: ./.github/workflows/puente-contable.yml")) expect(line).toMatch(/uses: [\w/-]+@[a-f0-9]{40}\s*$/);
    expect(ci).toContain("persist-credentials: false");
    expect(ci).toContain("cancel-in-progress: ${{ github.ref != 'refs/heads/main' }}");
  });
  it("requires full unit execution with an exact evidence union",()=> {
    expect(ci).toContain("CI_TEST_SHARD: ${{ matrix.shard }}/${{ needs.changes.outputs.shards }}");
    expect(ci).toContain("run: node scripts/ci/line-coverage.mjs --lc --shard");
    expect(ci).toContain("node scripts/ci/line-coverage.mjs --lc --merge");
    expect(ci.match(/path: reports\/ci-evidence\s+merge-multiple: false/g)).toHaveLength(1);
    expect(ci).toContain("fail-fast: false");
    expect(ci).not.toMatch(/full-pilot|ready_for_review/);
    expect(ci).toMatch(/quality:\s+name: Types and build\s+needs: changes/);
    expect(ci).toContain("if-no-files-found: error");
    expect(ci).toContain("node scripts/ci/verify-test-evidence.mjs reports/ci-evidence");
    expect(ci).not.toMatch(/continue-on-error|--retry|--passWithNoTests/);
  });
  it("retains output guards and conditional backend validation",()=> {
    for(const command of ["bun run lint -- --max-warnings 0","bun run audit:no-env","bun run audit:soft-delete","bun run audit:sonner","bun run typecheck","bun run test:dependencies","bun run build","bash scripts/check-bundle-size.sh","bash scripts/check-sourcemaps.sh","bun run test:pdf","bash scripts/db/local-verify.sh --no-behavioral","bash scripts/ci/edge.sh"]) expect(ci).toContain(command);
    expect(ci.indexOf("bun run build")).toBeLessThan(ci.indexOf("bash scripts/check-bundle-size.sh"));
    expect(ci).toContain("if: needs.changes.outputs.database == 'true'");
    expect(ci).toContain("if: needs.changes.outputs.edge == 'true'");
    expect(ci).toContain('CI_REPORT_COMPRESSED_SIZE: "false"');
  });
});
describe("final required check fails closed",()=> {
  it("accepts successful checks and explicitly irrelevant backend jobs",()=>expect(gate(required).status).toBe(0));
  it.each(["changes","quality","evidence","pdf","lint","tests","secrets"])("rejects a failed, cancelled, missing or skipped %s",name=> {
    for(const result of ["failure","cancelled","skipped",undefined]) expect(gate({...required,[name]:{result}}).status).not.toBe(0);
  });
  it.each(["database","edge"])("requires %s when selected",name=> {
    const selected={...required,images:{result:name==="database"?"success":"skipped"},changes:{result:"success",outputs:{...required.changes.outputs,[name]:"true"}}};
    expect(gate(selected).status).not.toBe(0);
    expect(gate({...selected,[name]:{result:"success"}}).status).toBe(0);
    expect(gate({...selected,[name]:{result:"cancelled"}}).status).not.toBe(0);
  });
  it("requires verified images for either SQL or the bridge", () => {
    const sql = {...required, changes:{result:"success",outputs:{database:"true",edge:"false"}},database:{result:"success"}};
    const bridge = {...required, "bridge-plan":{result:"success",outputs:{matrix:'[{"slot":"stable"}]'}}};
    for (const job of [sql, bridge]) {
      expect(gate({...job,images:{result:"success"}}).status).toBe(0);
      for (const result of ["failure","cancelled","skipped",undefined]) {
        expect(gate({...job,images:{result}}).status).not.toBe(0);
      }
    }
    expect(gate({...required,images:undefined}).status).not.toBe(0);
  });
  it("rejects missing or malformed area decisions",()=> {
    for(const value of ["",undefined,"False","unknown"]) expect(gate({...required,changes:{result:"success",outputs:{database:value,edge:"false"}}}).status).not.toBe(0);
  });
});
