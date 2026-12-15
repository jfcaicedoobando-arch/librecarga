// @vitest-environment node
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { assertExactPaths, buildCatalog, classifyFiles, hash, validateRlsEvidence } from "../../../scripts/ci/test-catalog.mjs";
import { selectLatestReports, validateEvidence } from "../../../scripts/ci/verify-test-evidence.mjs";
import { splitTestsByEnvironment } from "../../../scripts/lib/testEnvSplit";
import { esArchivoPerf } from "../../../vitest.shared";

const catalog = buildCatalog();
const entries = ["src/a.test.ts", "scripts/b.test.ts"].map(path => ({ path, lane: "vitest-normal" }));
const fixtureCatalog = { schemaVersion: 1, sha: "a".repeat(40), treeDigest: hash(JSON.stringify(entries)), entries };
const makeReport = (index: number) => ({
  schemaVersion: 1, sha: fixtureCatalog.sha, treeDigest: fixtureCatalog.treeDigest,
  shard: { index, total: 2 }, status: "passed", unhandledErrors: 0, wallTimeMs: 10, cacheHit: true,
  environment: { maxWorkers: 2, lockDigest: "b".repeat(64) },
  discovered: entries.map(entry => ({ path: entry.path, project: "node" })),
  selected: [{ path: entries[index - 1].path, project: "node" }],
  files: [{
    path: entries[index - 1].path, project: "node", state: "passed",
    cases: { total: 1, passed: 1, failed: 0, skipped: 0, pending: 0 },
    durationMs: 1, phasesMs: { environment: 0, prepare: 0, collect: 0, setup: 0 }, retries: 0, flaky: 0,
  }],
});
const source = (file: string) => fs.readFileSync(file, "utf8");

describe("CI catalog: effective discovery", () => {
  it("registers the two reviewed Playwright visual suites", () => {
    for (const name of ["shared-ui", "calendarios"]) {
      expect(catalog.entries).toContainEqual({
        path: `e2e/visual/specs/${name}.spec.ts`, lane: "playwright-visual", mode: "manual",
        sha256: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
    }
  });
  it("covers the actual normal selector exactly, including script tests and excluding perf", () => {
    const split = splitTestsByEnvironment(process.cwd());
    const actual = [...split.node, ...split.jsdom].filter(path => !esArchivoPerf(path));
    const expected = catalog.entries.filter(entry => entry.lane === "vitest-normal").map(entry => entry.path);
    expect(() => assertExactPaths(expected, actual, "normal discovery")).not.toThrow();
    expect(actual).toContain("scripts/__tests__/audit-acl-preservation.test.ts");
    expect(split.node).toContain("src/__tests__/scripts/vitestPerfSelection.test.ts");
  });

  it("discovers the CRM SQL suite under the actual RLS runner pattern", () => {
    expect(catalog.entries).toContainEqual(expect.objectContaining({ path: "supabase/tests/rls/test_rls_crm_oportunidad_empresa.sql", lane: "sql-rls" }));
    expect(source("scripts/ci/run-rls-suites.sh")).toContain("-name 'test_rls_*.sql'");
    const sql = source("supabase/tests/rls/test_rls_crm_oportunidad_empresa.sql");
    expect(sql).toMatch(/^BEGIN;/m);
    expect(sql).toMatch(/^ROLLBACK;\s*$/m);
    expect(sql).not.toMatch(/^COMMIT;/m);
  });

  it("classifies the bridge SQL and offline evidence as automatic checks", () => {
    for (const name of ["apertura", "fuentes", "rep_lote"]) {
      const file = "supabase/tests/librepaq_" + name + ".sql";
      expect(catalog.entries).toContainEqual(expect.objectContaining({
        path: file, lane: "sql-puente-contable", mode: "automatic",
      }));
      expect(source(file)).toMatch(/^ROLLBACK;\s*$/m);
      expect(source(file)).not.toMatch(/^COMMIT;/m);
    }
    expect(catalog.entries).toContainEqual(expect.objectContaining({
      path: "scripts/puente/local-evidence.test.mjs", lane: "node-puente-contable", mode: "automatic",
    }));
  });

  it("routes handover behavior to guards and checks product ACL before harness grants", () => {
    const guard = "supabase/tests/cotizacion_handover_tenant_scope.sql";
    const acl = "supabase/tests/rls/_ci_check_handover_tenant_acl.sql";
    expect(catalog.entries).toContainEqual(expect.objectContaining({ path: guard, lane: "sql-guards" }));
    expect(catalog.entries).toContainEqual(expect.objectContaining({ path: acl, lane: "sql-support" }));
    for (const preparer of ["scripts/ci/rls-prepare-db.sh", "scripts/db/local-verify.sh"]) {
      const script = source(preparer);
      const check = script.indexOf(`-f ${acl} || exit 1`);
      expect(check).toBeGreaterThan(script.indexOf("done <<< \"$isolated_history\""));
      expect(check).toBeLessThan(script.indexOf(preparer.includes("rls-prepare")
        ? "replay_profile_begin replay_final_check"
        : "run_sql supabase/tests/rls/_ci_post_migrate.sql", check));
    }
    expect(source(guard)).toMatch(/^BEGIN;/m);
    expect(source(guard)).toMatch(/^ROLLBACK;\s*$/m);
    expect(source(guard)).not.toMatch(/^COMMIT;/m);
  });

  it("classifies invoice and broker ACL preflights separately from their behavioral guards", () => {
    const invoices = "supabase/tests/rls/_ci_check_facturas_filtros_acl.sql";
    const brokers = "supabase/tests/rls/_ci_check_broker_trigger_acl.sql";
    for (const file of [invoices, brokers]) {
      expect(catalog.entries).toContainEqual(expect.objectContaining({ path: file, lane: "sql-support", mode: "support" }));
    }
    for (const file of ["supabase/tests/facturas_filtros_globales.sql", "supabase/tests/broker_trigger_acl.sql"]) {
      expect(catalog.entries).toContainEqual(expect.objectContaining({ path: file, lane: "sql-guards" }));
    }
    for (const preparer of ["scripts/ci/rls-prepare-db.sh", "scripts/db/local-verify.sh"]) {
      const script = source(preparer);
      const check = script.indexOf(`-f ${invoices} || exit 1`);
      expect(check).toBeGreaterThan(script.indexOf("done <<< \"$isolated_history\""));
      expect(check).toBeLessThan(script.indexOf(preparer.includes("rls-prepare")
        ? "replay_profile_begin replay_final_check"
        : "run_sql supabase/tests/rls/_ci_post_migrate.sql", check));
    }
    const post = source("supabase/tests/rls/_ci_post_migrate.sql");
    expect(post.indexOf("\\ir _ci_check_broker_trigger_acl.sql")).toBeGreaterThanOrEqual(0);
    expect(post.indexOf("\\ir _ci_check_broker_trigger_acl.sql")).toBeLessThan(
      post.indexOf("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;"));
  });

  it("preserves historical broker helper ACLs before and after artificial grants", () => {
    const acl = "supabase/tests/rls/_ci_check_broker_helper_acl.sql";
    expect(catalog.entries).toContainEqual(expect.objectContaining({ path: acl, lane: "sql-support" }));
    const post = source("supabase/tests/rls/_ci_post_migrate.sql");
    const check = "\\ir _ci_check_broker_helper_acl.sql";
    const grant = post.indexOf("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;");
    expect(post.indexOf(check)).toBeGreaterThanOrEqual(0);
    expect(post.indexOf(check)).toBeLessThan(grant);
    expect(post.split(check)).toHaveLength(4);
    for (const signature of ["public._broker_actual(uuid)", "public._broker_de_pago(uuid, uuid, uuid)"]) {
      const undo = post.indexOf(`REVOKE EXECUTE ON FUNCTION ${signature} FROM authenticated, service_role;`);
      expect(undo).toBeGreaterThan(grant);
      expect(undo).toBeLessThan(post.indexOf(check, grant));
    }
    expect(source("supabase/tests/broker_trigger_acl.sql")).toContain("\\ir rls/_ci_check_broker_helper_acl.sql");
    expect(source(acl)).toContain("proc.prorettype <> 'public.crm_brokers'::regtype");
    expect(source(acl)).toContain("ARRAY['search_path=public']::text[]");
    expect(source(acl)).toContain("pg_catalog.has_function_privilege(client_role, fn, 'EXECUTE')");
    expect(source(acl)).not.toMatch(/^(?:GRANT|REVOKE|CREATE FUNCTION)/m);
  });

  it("preserves the margin helper owner-only ACL around blanket CI grants", () => {
    const acl = "supabase/tests/rls/_ci_check_cotizacion_margen_acl.sql";
    expect(catalog.entries).toContainEqual(expect.objectContaining({ path: acl, lane: "sql-support" }));
    for (const preparer of ["scripts/ci/rls-prepare-db.sh", "scripts/db/local-verify.sh"]) {
      expect(source(preparer)).toContain(`-f ${acl} || exit 1`);
    }
    const post = source("supabase/tests/rls/_ci_post_migrate.sql");
    const grant = post.indexOf("GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated, service_role;");
    const revoke = post.indexOf("REVOKE EXECUTE ON FUNCTION public._cotizacion_margen_pct(uuid) FROM authenticated, service_role;");
    const check = post.indexOf("\\ir _ci_check_cotizacion_margen_acl.sql");
    expect(grant).toBeGreaterThanOrEqual(0);
    expect(revoke).toBeGreaterThan(grant);
    expect(check).toBeGreaterThan(revoke);
    expect(source(acl)).toContain("pg_catalog.aclexplode(v_proc.proacl)");
    expect(source(acl)).toContain("ARRAY['anon', 'authenticated', 'service_role']");
    expect(source(acl)).toContain("RAISE EXCEPTION 'CI_COTIZACION_MARGEN_ACL");
  });

  it("preserves the special-quote trigger ACL outside the frozen post-migrate companion", () => {
    const check = "supabase/tests/rls/_ci_check_cotizacion_especial_acl.sql";
    const preserve = "supabase/tests/rls/_ci_preserve_cotizacion_especial_acl.sql";
    for (const path of [check, preserve]) {
      expect(catalog.entries).toContainEqual(expect.objectContaining({ path, lane: "sql-support" }));
    }
    for (const preparer of ["scripts/ci/rls-prepare-db.sh", "scripts/db/local-verify.sh"]) {
      expect(source(preparer)).toContain(`-f ${check} || exit 1`);
    }
    for (const preparer of ["scripts/ci/database-full.sh", "scripts/db/local-verify.sh"]) {
      const text = source(preparer);
      expect(text.indexOf(preserve)).toBeGreaterThan(text.indexOf("supabase/tests/rls/_ci_post_migrate.sql"));
    }
    expect(source(preserve)).toContain("REVOKE EXECUTE ON FUNCTION public._cotizacion_autorizacion_guard() FROM authenticated, service_role;");
    expect(source(preserve)).toContain("\\ir _ci_check_cotizacion_especial_acl.sql");
    expect(source(check)).toContain("pg_catalog.aclexplode(v_proc.proacl)");
    expect(source(check)).toContain("search_path=pg_catalog, public, pg_temp");
  });

  it("labels manual/backend lanes without claiming they ran in ordinary CI", () => {
    const files = catalog.entries.map(entry => entry.path);
    const guards = catalog.entries.filter(entry => entry.lane === "sql-guards").map(entry => entry.path);
    const support = Object.fromEntries(catalog.entries.filter(entry => entry.lane === "sql-support").map(entry => [entry.path, entry.reason]));
    const synthetic = classifyFiles([...files, "supabase/functions/synthetic/smoke_test.ts"], guards, support);
    expect(synthetic.find(entry => entry.path.endsWith("/smoke_test.ts"))?.mode).toBe("manual");
    const pdf = fs.globSync("tests/pdf/**/*.test.tsx").map(file => file.replaceAll("\\", "/")).sort();
    expect(pdf).toContain("tests/pdf/carteraPagination.test.tsx");
    expect(catalog.entries.filter(entry => entry.lane === "pdf-real" && entry.mode === "automatic")
      .map(entry => entry.path).sort()).toEqual(pdf);
  });

  it("routes only the exact selector148 npm test files to its Node lane", () => {
    const expected = catalog.entries.filter(entry => entry.lane === "node-selector148").map(entry => entry.path);
    const pkg = JSON.parse(source("scripts/ci/selector148/package.json"));
    expect(pkg.scripts.test).toBe("node --test tests/profile.test.cjs");
    const actual = pkg.scripts.test.slice("node --test ".length).split(/\s+/)
      .map((file: string) => `scripts/ci/selector148/${file}`);
    expect(() => assertExactPaths(expected, actual, "selector148 npm test discovery")).not.toThrow();
    expect(expected.every(file => fs.existsSync(file))).toBe(true);
    expect(catalog.entries.find(entry => entry.path === expected[0])?.mode).toBe("manual");
    expect(source("scripts/ci/database-full.sh")).toMatch(/^node scripts\/ci\/selector148\/static-check\.cjs\r?\nnpm test --prefix scripts\/ci\/selector148$/m);
  });

  it("rejects unexecuted new selector148 CJS tests instead of accepting a folder wildcard", () => {
    const files = catalog.entries.map(entry => entry.path);
    const guards = catalog.entries.filter(entry => entry.lane === "sql-guards").map(entry => entry.path);
    const support = Object.fromEntries(catalog.entries.filter(entry => entry.lane === "sql-support").map(entry => [entry.path, entry.reason]));
    for (const extra of ["scripts/ci/selector148/tests/new.test.cjs", "scripts/ci/selector148/tests/nested/profile.test.cjs"]) {
      expect(() => classifyFiles([...files, extra], guards, support)).toThrow(/no execution lane/);
    }
  });

  it("keeps offline contracts in the unconditional changes job after runtime selection", () => {
    const ci=source(".github/workflows/ci.yml");
    const offline=source("scripts/ci/offline.sh");
    expect(ci).toContain("run: bash scripts/ci/offline.sh");
    expect(ci.indexOf("node-version-file: .node-version")).toBeLessThan(ci.indexOf("run: bash scripts/ci/offline.sh"));
    for(const command of ["node --test scripts/ci/package-scripts.test.mjs", "python3 -B -m unittest discover -s scripts/ci/demo-persistence-review", "node --test scripts/ci/post-deploy-smoke.test.mjs"])
      expect(offline).toContain(command);
    expect(offline).not.toMatch(/continue-on-error|\|\| true/);
  });

  it("routes only the executed dependency security command to its automatic Node lane", () => {
    const expected = catalog.entries.filter(entry => entry.lane === "node-dependency-security");
    const pkg = JSON.parse(source("package.json"));
    expect(pkg.scripts["test:dependencies"]).toMatch(/^node --test /);
    const actual = pkg.scripts["test:dependencies"].slice("node --test ".length).split(/\s+/);
    expect(() => assertExactPaths(expected.map(entry => entry.path), actual, "dependency security command discovery"))
      .not.toThrow();
    expect(expected).toEqual([
      "scripts/tests/dependency-security.test.mjs",
      "scripts/tests/postgres-loader-contracts.test.mjs",
      "scripts/tests/supabase-sdk-contracts.test.mjs",
      "scripts/tests/vitest-alignment.test.mjs",
    ].map(path => expect.objectContaining({
      path, mode: "automatic", sha256: hash(fs.readFileSync(path)),
    })));

    const checks = source(".github/workflows/ci.yml");
    expect(checks).toContain("bun run test:dependencies");
    expect(checks.indexOf("bash scripts/ci/install.sh")).toBeLessThan(checks.indexOf("bun run test:dependencies"));
    expect(checks).not.toContain("continue-on-error");

    const guards = catalog.entries.filter(entry => entry.lane === "sql-guards").map(entry => entry.path);
    const support = Object.fromEntries(catalog.entries.filter(entry => entry.lane === "sql-support").map(entry => [entry.path, entry.reason]));
    for (const extra of ["scripts/tests/extra-security.test.mjs", "scripts/tests/nested/dependency-security.test.mjs",
      "scripts/tests/nested/supabase-sdk-contracts.test.mjs"]) {
      expect(() => classifyFiles([...catalog.entries.map(entry => entry.path), extra], guards, support))
        .toThrow(/no execution lane/);
    }
  });
});

describe("CI execution gate: exact union, never count-only", () => {
  it("accepts complete disjoint successful shards", () => {
    expect(validateEvidence(fixtureCatalog, [makeReport(1), makeReport(2)], 2)).toMatchObject({ files: 2, shards: 2, cases: { passed: 2 } });
  });
  it.each([8, 10, 14])("requires all %i reports, including the final shard, with an exact disjoint union", (count) => {
    const shardEntries = Array.from({ length: 40 }, (_, index) => ({ path: `src/shard-${index}.test.ts`, lane: "vitest-normal" }));
    const shardCatalog = { ...fixtureCatalog, entries: shardEntries, treeDigest: hash(JSON.stringify(shardEntries)) };
    const reports = Array.from({ length: count }, (_, index) => {
      const selected = shardEntries.filter((_, entryIndex) => entryIndex % count === index).map(({ path }) => ({ path, project: "node" }));
      return {
        ...makeReport(1), treeDigest: shardCatalog.treeDigest, shard: { index: index + 1, total: count },
        discovered: shardEntries.map(({ path }) => ({ path, project: "node" })), selected,
        files: selected.map(file => ({ ...makeReport(1).files[0], ...file })),
      };
    });
    expect(validateEvidence(shardCatalog, reports, count)).toMatchObject({ files: 40, shards: count, cases: { passed: 40 } });
    expect(() => validateEvidence(shardCatalog, reports.slice(0, count - 1), count)).toThrow(/Expected/);
    const duplicate = structuredClone(reports);
    duplicate[count - 1].selected = duplicate[0].selected;
    duplicate[count - 1].files = duplicate[0].files;
    expect(() => validateEvidence(shardCatalog, duplicate, count)).toThrow(/duplicate actual path/);
    const missing = structuredClone(reports);
    missing[count - 1].selected.pop(); missing[count - 1].files.pop();
    expect(() => validateEvidence(shardCatalog, missing, count)).toThrow(/missing/);
    for (const change of ['failed', 'skipped', 'wrong-total', 'wrong-sha', 'wrong-run']) {
      const altered = structuredClone(reports);
      const last = altered[count - 1];
      if (change === 'failed') last.status = 'failed';
      if (change === 'skipped') { last.files[0].cases.passed = 0; last.files[0].cases.skipped = 1; }
      if (change === 'wrong-total') last.shard.total = count - 1;
      if (change === 'wrong-sha') last.sha = 'b'.repeat(40);
      if (change === 'wrong-run') Object.assign(last, { run: { id: 'other-run', attempt: '1', event: 'workflow_dispatch' } });
      expect(() => validateEvidence(shardCatalog, altered, count)).toThrow();
    }

  });
  it("rejects absent reports, duplicate shards and changed SHA/catalog", () => {
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1)], 2)).toThrow(/Expected/);
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), makeReport(1)], 2)).toThrow(/duplicate/);
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), { ...makeReport(2), sha: "b".repeat(40) }], 2)).toThrow(/identity/);
    expect(() => validateEvidence({ ...fixtureCatalog, treeDigest: "0".repeat(64) }, [makeReport(1), makeReport(2)], 2)).toThrow(/identity/);
  });
  it("rejects incomplete pre-shard discovery even if selected modules pass", () => {
    const report = makeReport(2);
    report.discovered = [report.discovered[1]];
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/complete discovery/);
  });
  it("rejects an equal-count substitution, duplicate execution or selected-but-unrun module", () => {
    const report = makeReport(2);
    report.selected[0].path = report.files[0].path = "src/missing.test.ts";
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/missing/);
    report.selected[0].path = report.files[0].path = entries[0].path;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/duplicate/);
    report.files = [];
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/empty/);
  });
  it.each(["failed", "interrupted", "running"])("rejects %s reports", status => {
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), { ...makeReport(2), status }], 2)).toThrow(/cleanly/);
  });
  it.each(["failed", "skipped", "pending"] as const)("rejects %s cases", state => {
    const report = makeReport(2);
    report.files[0].cases.passed = 0;
    report.files[0].cases[state] = 1;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/cases/);
  });
  it("rejects unhandled errors, empty test files, retries, flaky passes and invalid timing", () => {
    const report = makeReport(2);
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), { ...report, unhandledErrors: 1 }], 2)).toThrow(/cleanly/);
    report.files[0].cases.total = report.files[0].cases.passed = 0;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/Empty/);
    report.files[0].cases.total = report.files[0].cases.passed = 1;
    report.files[0].retries = 1;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/Retried/);
    report.files[0].retries = 0; report.files[0].flaky = 1;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/flaky/);
    report.files[0].flaky = 0; report.files[0].durationMs = -1;
    expect(() => validateEvidence(fixtureCatalog, [makeReport(1), report], 2)).toThrow(/duration/);
  });
});


describe("RLS runner: discovery and red controls without a database", () => {
  const runner = path.resolve("scripts/ci/run-rls-suites.sh");
  function runFixture(names: string[], fail = false) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "ci-rls-discovery-"));
    try {
      const suites = path.join(root, "supabase/tests/rls");
      fs.mkdirSync(suites, { recursive: true });
      for (const name of names) fs.writeFileSync(path.join(suites, name), "BEGIN;\nROLLBACK;\n");
      fs.writeFileSync(path.join(root, "psql"), `#!/usr/bin/env bash\nexit ${fail ? 3 : 0}\n`, { mode: 0o700 });
      const result = spawnSync("bash", [runner], {
        cwd: root, encoding: "utf8",
        env: { ...process.env, PATH: `${root}${path.delimiter}${process.env.PATH}`, LOG_DIR: path.join(root, "logs"), GITHUB_STEP_SUMMARY: "/dev/null" },
      });
      const evidence = path.join(root, "logs/execution.tsv");
      return { status: result.status, output: result.stdout + result.stderr, evidence: fs.existsSync(evidence) ? fs.readFileSync(evidence, "utf8") : "" };
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
  it("rejects empty and formerly orphaned SQL before invoking psql", () => {
    expect(runFixture([]).status).toBe(1);
    const orphan = runFixture(["test_crm_oportunidad_empresa.sql"]);
    expect(orphan.status).toBe(1);
    expect(orphan.output).toContain("sin runner RLS");
    expect(orphan.evidence).toBe("");
  });
  it("executes the discovered CRM name and records only path/status/duration", () => {
    const result = runFixture(["test_rls_crm_oportunidad_empresa.sql"]);
    expect(result.status).toBe(0);
    expect(result.evidence).toMatch(/test_rls_crm_oportunidad_empresa\.sql\tpassed\t\d+/);
  });
  it("preserves a psql failure and records failed evidence", () => {
    const result = runFixture(["test_rls_crm_oportunidad_empresa.sql"], true);
    expect(result.status).toBe(1);
    expect(result.evidence).toMatch(/test_rls_crm_oportunidad_empresa\.sql\tfailed\t\d+/);
  });
});

describe("CI wiring: evidence is required by the existing aggregate check", () => {
  it("uploads even on failure and gates successful matrix results by the exact report union", () => {
    const ci = source(".github/workflows/ci.yml");
    expect(ci).toContain("CI_EVIDENCE_DIR: reports/ci-evidence");
    expect(ci).toContain("if-no-files-found: error");
    expect(ci).toContain("pattern: vitest-evidence-*");
    expect(ci).toContain("node scripts/ci/verify-test-evidence.mjs reports/ci-evidence");
    expect(ci).toContain("fail-fast: false");
    expect(source("vitest.config.ts")).toContain("./scripts/ci/vitest-evidence-reporter.ts");
  });
});


describe("CI evidence: re-run failed jobs", () => {
  const provenance = (index: number, attempt: string, status = "passed") => ({ ...makeReport(index), status, run: { id: "123", attempt, event: "pull_request" } });
  const current = { id: "123", attempt: "2", event: "pull_request" };
  it("retains an earlier successful shard and selects the newest report for a rerun shard", () => {
    const selected = selectLatestReports([provenance(1, "1"), provenance(2, "1", "failed"), provenance(2, "2")], current);
    expect(validateEvidence(fixtureCatalog, selected, 2)).toMatchObject({ files: 2, attemptByShard: ["1", "2"] });
  });
  it("never falls back from a newer failure to an older pass", () => {
    const selected = selectLatestReports([provenance(1, "1"), provenance(2, "1"), provenance(2, "2", "failed")], current);
    expect(() => validateEvidence(fixtureCatalog, selected, 2)).toThrow(/cleanly/);
  });
  it("rejects another run, future attempt, event mismatch and duplicate shard attempts", () => {
    expect(() => selectLatestReports([{ ...provenance(1, "1"), run: { ...current, id: "456" } }], current)).toThrow(/another run/);
    expect(() => selectLatestReports([provenance(1, "3")], current)).toThrow(/future attempt/);
    expect(() => selectLatestReports([provenance(1, "1")], { ...current, event: "push" })).toThrow(/another event/);
    expect(() => selectLatestReports([provenance(1, "1"), provenance(1, "1")], current)).toThrow(/Duplicate/);
  });
});


describe("RLS evidence exact union", () => {
  const sqlCatalog = { sha: "a".repeat(40), entries: [{ path: "test_rls_crm.sql", lane: "sql-rls" }] };
  const header = "path\tstatus\tdurationMs\n";
  it("accepts exactly the successful discovered paths", () => {
    expect(validateRlsEvidence(sqlCatalog, header + "test_rls_crm.sql\tpassed\t12\n")).toMatchObject({ files: 1, durationMs: 12 });
  });
  it("rejects omitted, duplicated, failed or unexpected paths", () => {
    for (const body of ["", "test_rls_other.sql\tpassed\t12\n", "test_rls_crm.sql\tfailed\t12\n", "test_rls_crm.sql\tpassed\t12\ntest_rls_crm.sql\tpassed\t12\n"]) {
      expect(() => validateRlsEvidence(sqlCatalog, header + body)).toThrow();
    }
  });
});
