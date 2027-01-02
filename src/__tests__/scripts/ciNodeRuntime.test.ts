// @vitest-environment node
import {expect,it} from "vitest";
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
const read=(file:string)=>readFileSync(file,"utf8");
it("selects runtimes from the same version files used by developers",()=> {
  const pkg=JSON.parse(read("package.json"));
  expect(read(".node-version").trim()).toBe(pkg.engines.node);
  expect(read(".nvmrc").trim()).toBe(pkg.engines.node);
  expect(read(".bun-version").trim()).toBe(pkg.engines.bun);
  const ci=read(".github/workflows/ci.yml");
  expect(ci).toContain("node-version-file: .node-version");
  expect(ci).toContain("bun-version-file: .bun-version");
  expect(ci).toContain("package-manager-cache: false");
  expect(read("scripts/ci/install.sh")).toContain("assert.equal(process.versions.node, pkg.engines.node)");
});
it("verifies the frozen lockfile on cache hits and misses",()=> {
  const script=read("scripts/ci/install.sh");
  expect(script).toContain("bun install --frozen-lockfile --ignore-scripts");
  expect(script).toContain('test "$before" = "$(sha256sum bun.lock)"');
  const ci=read(".github/workflows/ci.yml");
  expect(ci).toContain("hashFiles('.node-version','.bun-version','package.json','bun.lock')");
  expect(ci).not.toContain("if: steps.deps.outputs.cache-hit");
});

it("resolves the shared setup and keeps the history required by each job", () => {
  const script = 'console.log(JSON.stringify(Bun.YAML.parse(await Bun.file(".github/workflows/ci.yml").text()).jobs))';
  type Step = { name?: string; run?: string; if?: string; uses?: string; with?: Record<string, unknown> };
  const jobs: Record<string, { steps: Step[]; needs?: unknown; if?: string }> = JSON.parse(execFileSync("bun", ["-e", script], { encoding: "utf8" }));

  const setup = jobs.quality.steps.slice(1, 4);
  expect(setup.map(step => step.name)).toEqual(["Node", "Bun", "Dependencies"]);
  const bridge = jobs.bridge.steps;
  expect(bridge[1].run).toContain("node scripts/ci/pull-image.mjs prepare");
  const wait = bridge.findIndex(step => step.name === "Comprobar la descarga del intento actual");
  expect(wait).toBeGreaterThan(1);
  expect(bridge[wait].run).toContain("ci-images.ready");
  expect(bridge.slice(5, wait).map(step => step.uses?.split("@")[0])).toEqual(["denoland/setup-deno", "oven-sh/setup-bun"]);
  const databaseSetup = [bridge[1], ...setup, bridge[wait], {
    name: "Validar lote sin acceso a registros", id: "verified", run: "node scripts/ci/pull-image.mjs offline lc",
  }];
  for (const name of ["quality", "evidence", "tests", "pdf", "database", "edge", "lint"]) {
    const steps = jobs[name].steps;
    const expected = name === "database" ? databaseSetup : setup;
    const install = 1 + expected.length;
    expect(steps.slice(1, install), name).toEqual(expected);
    expect(steps[install], name).toMatchObject({ name: "Install", run: "bash scripts/ci/install.sh" });
    expect(steps[install].if, name).toBe(name === "quality"
      ? undefined : "github.job != 'evidence' || github.event_name == 'pull_request'");
  }
  for (const name of ["changes", "bridge-plan", "result"]) {
    expect(jobs[name].steps[0].with?.["fetch-depth"], name).toBe("${{ github.event.commits[1] && '0' || '2' }}");
  }
  for (const name of ["tests", "evidence"]) {
    expect(jobs[name].steps[0].with?.["fetch-depth"], name).toBe(2);
  }
  for (const step of jobs.evidence.steps.slice(2, 5)) {
    expect(step.if).toBe("github.job != 'evidence' || github.event_name == 'pull_request'");
  }
  expect(jobs.images).not.toHaveProperty("needs");
  expect(jobs.images).not.toHaveProperty("if");
  for (const name of ["secrets", "database", "quality"]) {
    expect(jobs[name].steps[0].with?.["fetch-depth"], name).toBe(0);
  }
});
