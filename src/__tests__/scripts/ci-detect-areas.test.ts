/** Clasificación de cambios para Edge y BD. */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const SCRIPT = join(process.cwd(), "scripts/ci/detect-areas.sh");
// CI runs this integration test on Linux. On Windows, skip only if bash truly
// is not installed instead of failing the whole local Vitest run with ENOENT.
const BASH_DISPONIBLE = spawnSync("bash", ["--version"], { stdio: "ignore" }).status === 0;
const FULL_RUN = { edge: "true", database: "true" };
const EMPTY_DIFF = { edge: "false", database: "false" };

const IDENTIDAD = {
  GIT_AUTHOR_NAME: "CI",
  GIT_AUTHOR_EMAIL: "ci@example.com",
  GIT_COMMITTER_NAME: "CI",
  GIT_COMMITTER_EMAIL: "ci@example.com",
};

let repo: string;

function git(args: string[], env: Record<string, string> = {}): string {
  return execFileSync("git", args, {
    cwd: repo,
    encoding: "utf8",
    env: { ...process.env, ...IDENTIDAD, ...env },
  }).trim();
}

/** Crea un commit con las rutas dadas (contenido irrelevante). */
function commit(rutas: string[], padre?: string, contenido = `contenido ${Math.random()}\n`): string {
  const index = join(repo, `idx-${Math.random().toString(36).slice(2)}`);
  const env = { GIT_INDEX_FILE: index };
  const blobPath = join(repo, "blob.tmp");
  writeFileSync(blobPath, contenido);
  const blob = git(["hash-object", "-w", blobPath]);
  for (const r of rutas) {
    git(["update-index", "--add", "--cacheinfo", `100644,${blob},${r}`], env);
  }
  const tree = git(["write-tree"], env);
  const args = ["commit-tree", tree, "-m", "prueba"];
  if (padre) args.push("-p", padre);
  return git(args, env);
}

/** Corre el detector como en CI y devuelve las salidas escritas. */
function detectar(env: Record<string, string>): Record<string, string> {
  const outFile = join(repo, `out-${Math.random().toString(36).slice(2)}.txt`);
  writeFileSync(outFile, "");
  execFileSync("bash", [SCRIPT], {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      EVENT_NAME: "",
      BASE_SHA: "",
      BEFORE_SHA: "",
      HEAD_SHA: "",
      GITHUB_OUTPUT: outFile,
      ...env,
    },
  });
  const salidas: Record<string, string> = {};
  for (const linea of readFileSync(outFile, "utf8").split("\n")) {
    const [k, v] = linea.split("=");
    if (k && v !== undefined) salidas[k] = v;
  }
  return salidas;
}

let base: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "detect-areas-"));
  git(["init", "-q", "-b", "main"]);
  // Reproduce el entorno real: git entrecomilla rutas no ASCII.
  git(["config", "core.quotePath", "true"]);
  git(["config", "diff.renames", "true"]);
  base = commit(["README.md"]);
  git(["update-ref", "refs/heads/main", base]);
});

afterAll(() => {
  rmSync(repo, { recursive: true, force: true });
});

describe.skipIf(!BASH_DISPONIBLE)("scripts/ci/detect-areas.sh", () => {
  it.each(["scripts/ci/drizzle-history/control.mjs", "scripts/ci/drizzle-history/0021_refacturar_proforma_rpc.sql"])("%s activa guards DB", (file) => {
    const head = commit([file], base);
    expect(detectar({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }).database).toBe("true");
    expect(readFileSync(".github/workflows/ci.yml", "utf8")).toContain("needs.changes.outputs.database");
  });

  it("Markdown con acentos/ñ no activa backend", () => {
    const head = commit(
      [".lovable/plan/factura-que-no-timbra-por-la-fecha-del-día-anterior-ñ.md"],
      base,
    );
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head })).toMatchObject({
      edge: "false",
      database: "false",
    });
  });

  it("un archivo de código no activa backend", () => {
    const head = commit(["src/features/demo/Componente.tsx"], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head })).toMatchObject(EMPTY_DIFF);
  });

  it.each(["scripts/check-edge-entrypoints.sh", "tests/contracts/money.json"])("%s activates Edge adapter verification", (ruta) => {
    const head = commit([ruta], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head })).toMatchObject({ edge: "true" });
  });

  it.each(["workflow_dispatch", "schedule", "merge_group", "desconocido", ""])(
    "el evento %s conserva TODO incluso con base y head iguales",
    (event) => {
      expect(detectar({ EVENT_NAME: event, BASE_SHA: base, BEFORE_SHA: base, HEAD_SHA: base }))
        .toEqual(FULL_RUN);
    },
  );

  it.each(["push", "pull_request"])("%s con base igual a head es un diff válido vacío", (event) => {
    expect(detectar({ EVENT_NAME: event, BASE_SHA: base, BEFORE_SHA: base, HEAD_SHA: base }))
      .toEqual(EMPTY_DIFF);
  });

  it("un commit vacío distinto de su padre no activa áreas", () => {
    const tree = git(["rev-parse", `${base}^{tree}`]);
    const head = git(["commit-tree", tree, "-p", base, "-m", "commit vacío"]);
    expect(head).not.toBe(base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head })).toEqual(EMPTY_DIFF);
  });

  it("un PR sin delta de árbol no activa áreas", () => {
    const tree = git(["rev-parse", `${base}^{tree}`]);
    const head = git(["commit-tree", tree, "-p", base, "-m", "PR sin delta"]);
    expect(detectar({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head })).toEqual(EMPTY_DIFF);
  });

  it("HEAD sigue siendo el default cuando no se pasa HEAD_SHA", () => {
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base })).toEqual(EMPTY_DIFF);
  });

  it.each([
    "drizzle/migrations/0005_pricing.sql",
    "drizzle/migrations/meta/_journal.json",
    "drizzle/schema.ts",
    "drizzle.config.ts",
    "drizzle/replay.json",
    "scripts/db/local-verify.sh",
    "scripts/ci/detect-areas.sh",
  ])("%s activa las comprobaciones de BD", (ruta) => {
    const head = commit([ruta], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head })).toMatchObject({
      database: "true",
    });
  });

  it.each([
    ["supabase/migrations/new.sql", "true", "true"],
    ["supabase/config.toml", "true", "false"],
    ["drizzle/schema.ts", "true", "true"],
    ["drizzle/migrations/0001_init.sql", "true", "true"],
    ["supabase/schema/function.sql", "false", "true"],
    ["src/integrations/supabase/types.ts", "false", "true"],
    ["supabase/tests/check.sql", "false", "true"],
    ["supabase/functions/new/index.ts", "true", "false"],
    ["scripts/audit-multirol/runner.mjs", "false", "false"],
    ["scripts/audit-no-env.mjs", "false", "true"],
    ["package.json", "true", "true"],
    ["bun.lock", "true", "true"],
    [".node-version", "true", "true"],
    [".bun-version", "true", "true"],
    [".nvmrc", "true", "true"],
    ["scripts/ci/install.sh", "true", "true"],
    ["scripts/ci/edge.sh", "true", "false"],
    ["scripts/qa/resico-preview-pdf.ts", "true", "false"],
    ["scripts/sandbox/facturapi-e2e-ppd-noobjeto.ts", "true", "false"],
    ["scripts/ci/setup-pg.sh", "false", "true"],
    ["unknown/new.config", "false", "false"],
    [".github/workflows/e2e.yml", "false", "false"],
    ["scripts/ci/lint-workflows.sh", "false", "false"],
    [".github/dependabot.yml", "false", "false"],
    ["scripts/ci/test-catalog.mjs", "false", "false"],
    ["scripts/ci/test-catalog/sql-support.json", "false", "false"],
    ["scripts/ci/verify-test-evidence.mjs", "false", "false"],
    ["scripts/ci/vitest-evidence-reporter.ts", "false", "false"],
    ["scripts/__tests__/audit-acl-preservation.test.ts", "false", "false"],
  ])("clasifica %s sin perder verificaciones", (ruta, edge, database) => {
    const head = commit([ruta], base);
    expect(detectar({ EVENT_NAME: "pull_request", BASE_SHA: base, HEAD_SHA: head }))
      .toEqual({ edge, database });
  });

  it("un diff mixto SQL/UI conserva BD", () => {
    const head = commit(["supabase/migrations/new.sql", "src/App.tsx"], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head }))
      .toMatchObject({ database: "true" });
  });

  it("en main valida el esquema si solo se regeneran los tipos de Supabase", () => {
    const head = commit(["src/integrations/supabase/types.ts"], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head }))
      .toEqual({ edge: "false", database: "true" });
  });

  it.each(["", "0".repeat(40), "f".repeat(40), "referencia-inexistente"])(
    "una base ausente o inválida (%s) conserva TODO",
    (invalidBase) => {
      for (const event of ["push", "pull_request"]) {
        expect(detectar({ EVENT_NAME: event, BEFORE_SHA: invalidBase, BASE_SHA: invalidBase, HEAD_SHA: base }))
          .toEqual(FULL_RUN);
      }
    },
  );

  it("una base que existe como blob no cuenta como commit válido", () => {
    const blob = git(["rev-parse", `${base}:README.md`]);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: blob, HEAD_SHA: base })).toEqual(FULL_RUN);
  });

  it("un head inválido conserva TODO", () => {
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: "head-inexistente" }))
      .toEqual(FULL_RUN);
  });

  it.each(["", "docs/parcial.md"])("un git diff fallido no acepta salida parcial '%s'", (partial) => {
    const bin = mkdtempSync(join(repo, "fake-bin-"));
    // Sólo falla diff; la validación previa de ambos commits continúa siendo real.
    writeFileSync(join(bin, "git"), [
      "#!/usr/bin/env bash",
      'if [ "$1" = diff ]; then',
      '  if [ -n "$PARTIAL_DIFF" ]; then printf "%s\\0" "$PARTIAL_DIFF"; fi',
      "  exit 1",
      "fi",
      'exec "$REAL_GIT" "$@"',
      "",
    ].join("\n"), { mode: 0o755 });
    const realGit = execFileSync("bash", ["-c", "command -v git"], { encoding: "utf8" }).trim();
    expect(detectar({
      EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: base,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`, REAL_GIT: realGit, PARTIAL_DIFF: partial,
    })).toEqual(FULL_RUN);
  });

  it("si no se puede preparar el archivo del diff conserva TODO", () => {
    expect(detectar({
      EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: base,
      TMPDIR: join(repo, "carpeta-inexistente"),
    })).toEqual(FULL_RUN);
  });

  it.each([
    ["src/Componente.tsx", "docs/Componente.md", "false", "false"],
    ["supabase/migrations/previa.sql", "docs/previa.md", "true", "true"],
    ["docs/anterior-ñ.md", "docs/nueva-con-á.md", "false", "false"],
  ])("renombrar %s a %s conserva la clasificación de ambos extremos", (origin, destination, edge, database) => {
    const contenido = "mismo contenido para que Git detecte el rename\n";
    const before = commit([origin], undefined, contenido);
    const head = commit([destination], before, contenido);
    expect(git(["diff", "--name-status", "--find-renames", before, head])).toContain("R100");
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: before, HEAD_SHA: head }))
      .toEqual({ edge, database });
  });

  it.each([
    ["src/Eliminado.tsx", "false", "false"],
    ["supabase/migrations/eliminada.sql", "true", "true"],
    ["supabase/functions/eliminada/index.ts", "true", "false"],
    [".github/workflows/eliminado.yml", "false", "false"],
    ["docs/eliminado.md", "false", "false"],
  ])("borrar %s conserva sus comprobaciones", (path, edge, database) => {
    const before = commit([path]);
    const head = commit([], before);
    expect(detectar({ EVENT_NAME: "pull_request", BASE_SHA: before, HEAD_SHA: head }))
      .toEqual({ edge, database });
  });

  it("preserva Unicode, espacios, tabs y saltos de línea sin partir rutas", () => {
    const head = commit(["docs/con acento-ñ\nsegunda\tlínea.md", "src/nombre extraño-ñ\narchivo.tsx"], base);
    expect(detectar({ EVENT_NAME: "push", BEFORE_SHA: base, HEAD_SHA: head }))
      .toEqual({ ...EMPTY_DIFF });
  });
});

