// @vitest-environment node
import {expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {createRequire} from "node:module";
import {resolve} from "node:path";
import ts from "typescript";

const require = createRequire(import.meta.url);

it("keeps the native compiler aligned with Remotion and the legacy API in tooling", () => {
  const version: string = require("typescript7/package.json").version;
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  const video = JSON.parse(readFileSync("remotion/package.json", "utf8"));
  expect(pkg.devDependencies.typescript7).toBe(`npm:typescript@${version}`);
  expect(video.devDependencies.typescript).toBe(version);
  expect(execFileSync(process.execPath, ["node_modules/typescript7/bin/tsc", "--version"], {encoding:"utf8"}).trim())
    .toBe(`Version ${version}`);
  expect(pkg.scripts.typecheck).toContain("node node_modules/typescript7/bin/tsc -b");
  expect(video.scripts.typecheck).toContain("node node_modules/typescript/bin/tsc");
  expect(ts.versionMajorMinor).toBe("6.0");
  expect(typeof ts.createSourceFile).toBe("function");
  expect(typeof ts.transpileModule).toBe("function");
  expect(pkg.devDependencies["@types/bun"]).toBe(pkg.engines.bun);
});

it("uses distinct incremental state and covers browser, PDF, Vite and Bun tools", () => {
  const config = JSON.parse(readFileSync("tsconfig.json", "utf8"));
  const files = new Set<string>();
  const caches = new Set<string>();
  for (const {path} of config.references) {
    const parsed = ts.getParsedCommandLineOfConfigFile(resolve(path), {}, {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: error => { throw Error(String(error.messageText)); },
    });
    expect(parsed?.errors).toEqual([]);
    expect(parsed?.options).toMatchObject({strict:true, noEmit:true, incremental:true});
    if (!parsed?.options.tsBuildInfoFile) throw Error(`Missing cache for ${path}`);
    caches.add(resolve(parsed.options.tsBuildInfoFile));
    for (const file of parsed.fileNames) files.add(resolve(file));
  }
  expect(caches.size).toBe(config.references.length);
  // A .ts sibling can shadow a .tsx of the same name during glob expansion.
  const omitted = ts.sys.readDirectory("src", [".ts", ".tsx"]).filter(file => !files.has(resolve(file)));
  expect(omitted).toEqual([]);
  for (const path of ["src/main.tsx", "vite.config.ts", "playwright.config.ts", "e2e/specs/01-login.spec.ts",
    "tests/pdf/fonts.test.tsx", "scripts/audit-multirol/run.ts", "scripts/puente/bundle-edges.ts",
    "scripts/ci/normalize-supabase-types.ts", "vitest.config.ts"]) {
    expect(files.has(resolve(path)), path).toBe(true);
  }
});

it("always checks TypeScript instead of treating cached state as success",()=> {
  const ci=readFileSync(".github/workflows/ci.yml","utf8");
  expect(ci).toContain("bun run typecheck");
  expect(ci).not.toMatch(/--noCheck|--no-check|path: \.cache\/tsc/);
  for(const project of ["app","node"]) {
    const config=readFileSync(`tsconfig.${project}.json`,"utf8");
    expect(config).toContain('"noEmit": true');
    expect(config).toContain(`"tsBuildInfoFile": ".cache/tsc/tsconfig.${project}.tsbuildinfo"`);
  }
});
