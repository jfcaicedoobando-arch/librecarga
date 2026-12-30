import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const { scripts } = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const fixtures = [];

afterEach(() => {
  for (const fixture of fixtures.splice(0)) rmSync(fixture, { recursive: true, force: true });
});

function runScript(script, args = [], failTool) {
  const fixture = mkdtempSync(join(tmpdir(), "elogistix-package-scripts-"));
  fixtures.push(fixture);
  const bin = join(fixture, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(fixture, "package.json"), JSON.stringify({ scripts }));
  const log = join(fixture, "calls.jsonl");
  for (const tool of ["eslint", "knip", "tsc", "vitest", "vite"]) {
    const executable = join(bin, tool);
    writeFileSync(executable, `#!/usr/bin/env node
const fs = require("node:fs");
fs.appendFileSync(process.env.SCRIPT_CALL_LOG, JSON.stringify({tool: ${JSON.stringify(tool)}, args: process.argv.slice(2)}) + "\\n");
process.exit(process.env.SCRIPT_FAIL_TOOL === ${JSON.stringify(tool)} ? 7 : 0);
`);
    chmodSync(executable, 0o755);
  }
  const result = spawnSync("bun", ["run", script, ...args], {
    cwd: fixture,
    env: { ...process.env, SCRIPT_CALL_LOG: log, SCRIPT_FAIL_TOOL: failTool ?? "" },
    encoding: "utf8",
  });
  if (result.error) throw result.error;
  return {
    status: result.status,
    calls: readFileSync(log, "utf8").trim().split("\n").map((line) => JSON.parse(line)),
    stderr: result.stderr,
  };
}

describe("package script execution contracts", () => {
  it("test:ci runs tests in a clean checkout and forwards the requested shard without coverage", () => {
    const result = runScript("test:ci", ["--", "--shard=2/14"]);
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [{ tool: "vitest", args: ["run", "--shard=2/14"] }]);
  });

  it("keeps the merge-only coverage command explicit", () => {
    const result = runScript("test:coverage:merge");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.calls, [{
      tool: "vitest", args: ["run", "--merge-reports=.vitest/blob", "--coverage"],
    }]);
  });

  it("ejecuta los controles aplicables y conserva la cobertura", async () => {
    const { fullPlan } = await import('./local.mjs');
    for (const mode of ['fast','doctor','local'])
      assert.equal(scripts['ci:'+mode], 'node scripts/ci/local.mjs '+mode);
    for (const active of [true,false]) {
      const plan = new Map(fullPlan({edge:active,database:active,bridge:active},[{file:'src/a.ts'}],'/tmp/test'));
      assert.ok(plan.get('lint').includes('--max-warnings'));
      assert.ok(plan.get('tests').includes('--coverage.include=src/a.ts'));
      assert.equal(plan.get('coverage'),'verify');
      for (const name of ['edge','database','bridge','replay']) assert.equal(Boolean(plan.get(name)),active);
    }
  });

  it("el límite local solo reduce los procesos de Vitest sin cambiar el plan", async () => {
    const { fullPlan } = await import('./local.mjs');
    const plan = n => fullPlan({edge:true,database:true,bridge:true},[{file:'src/a.ts'}],'/tmp/test',n);
    const base = plan('6');
    assert.ok(new Map(base).get('tests').includes('--maxWorkers=6'));
    const limited = plan('2');
    const tests = new Map(limited).get('tests');
    const idx = tests.indexOf('--maxWorkers=2');
    assert.ok(idx >= 0);
    tests[idx] = '--maxWorkers=6';
    assert.deepEqual(limited,base);
    for (const n of ['', '0','7','2 --no-coverage']) assert.throws(()=>plan(n),/LC_CI_WORKERS/);
  });

  it("recoge fallos independientes y bloquea sólo dependencias", async () => {
    const { execute } = await import('./local.mjs');
    const results=await execute([['tests',1],['coverage',2,'tests'],['casts',1],['build',2],['edge',null]],
      async (_,cmd)=>{ if (cmd===1) throw Error('expected'); });
    assert.deepEqual(Object.fromEntries(results.map(r=>[r.name,r.status])),
      {tests:'failed',coverage:'blocked',casts:'failed',build:'ok',edge:'skipped'});
  });
});
