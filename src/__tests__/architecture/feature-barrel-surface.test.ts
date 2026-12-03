/**
 * O4 (auditoría 2026-07-29) — Superficie pública de features CON barrel raíz.
 *
 * ARCHITECTURE.md exige barrel `index.ts` por feature como superficie
 * pública. Mientras el burn-down avanza, este test enforcea la regla SOLO
 * en los features que ya tienen barrel raíz (`BARRELED_FEATURES`): desde
 * fuera del feature solo se permite importar:
 *   · el barrel raíz            `@/features/<f>`
 *   · barrels de subcapa        `@/features/<f>/(services|hooks|domain|types|queryKeys)`
 *   · rutas lazy                `@/features/<f>/routes/...`
 *     (las rutas lazy de `src/routes/` son la superficie de navegación).
 * Cualquier otro deep import (`/services/<modulo>`, `/components/...`,
 * `/utils/...`, `/constants/...`) es violación, salvo baseline abajo.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import ts from "typescript";
import { walk, relPath } from "../../../scripts/lib/walk";

const ROOT = process.cwd();

/** Features con barrel raíz enforceado por este test. */
const BARRELED_FEATURES = ["tesoreria", "proformas", "cxp"] as const;

/** Subcapas permitidas como barrel (1 segmento). */
const ALLOWED_SUBLAYER = /^(services|hooks|domain|types|queryKeys|permissions)$/;

/**
 * Baseline de deep imports externos ya existentes (burn-down, mismo
 * criterio que CROSS_FEATURE_ALLOWLIST de eslint.config.js). Cada entrada
 * debe salir migrando al barrel o promoviendo el símbolo. NO agregar
 * entradas nuevas sin PR justificado.
 *
 * Nota: verificado contra HEAD (2026-07-29); difiere ligeramente del
 * inventario original de la auditoría (el consumidor de
 * `tesoreria/services/conciliacion` es hoy `cxp/hooks/useConciliacionPagoCellController.ts`,
 * no `cxp/components/ConciliacionPagoCell.tsx`) y suma un quinto caso en
 * `src/services/__tests__/idempotency.integration.test.ts`.
 */
const BASELINE: Record<string, string[]> = {
  "src/features/cxp/hooks/useConciliacionPagoCellController.ts": [
    "@/features/tesoreria/services/conciliacion",
  ],
  "src/features/embarques/services/submitProformaDialog.ts": [
    "@/features/proformas/domain/proforma",
  ],
  "src/features/facturacion/components/TabProformas.tsx": [
    "@/features/proformas/hooks/useConvertirProformaDirecto",
  ],
  "src/pdf/documents/ProformaHeader.tsx": [
    "@/features/proformas/domain/proformaDetalleHelpers",
  ],
  "src/services/__tests__/idempotency.integration.test.ts": [
    "@/features/proformas/services/consolidar",
  ],
};

/** Only actual declarations count; comments and virtual lint fixtures are data. */
function featureSpecifiers(text: string, file = "fixture.ts"): string[] {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const specifiers: string[] = [];
  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const specifier = node.moduleSpecifier;
      if (specifier && ts.isStringLiteral(specifier)) {
        const text = specifier.text;
        const canonical = text.startsWith(".")
          ? relPath(join(ROOT, "src"), resolve(dirname(file), text)) : text.slice(2);
        if ((text.startsWith(".") || text.startsWith("@/")) && canonical.startsWith("features/")) {
          specifiers.push(`@/${canonical.replace(/\.(?:tsx?|jsx?)$/, "").replace(/\/index$/, "")}`);
        }
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return specifiers;
}

describe("O4 — deep imports en features con barrel", () => {
  it("counts real type imports and reexports, not virtual source strings", () => {
    expect(featureSpecifiers(`
      import type { Real } from "@/features/cxp/services/real";
      export type { Other } from "@/features/proformas/types/real";
      const virtual = 'import { x } from "@/features/cxp/services/virtual";';
      // import { x } from "@/features/cxp/services/comment";
    `)).toEqual(["@/features/cxp/services/real", "@/features/proformas/types/real"]);
  });

  it("normaliza imports relativos e index explícito", () => {
    const file = join(ROOT, "src/features/embarques/example.ts");
    expect(featureSpecifiers('export { x } from "../cxp/services/private.ts"; import "../cxp/services/index";', file))
      .toEqual(["@/features/cxp/services/private", "@/features/cxp/services"]);
  });

  it("ningún deep import nuevo fuera de la baseline", () => {
    const offenders: string[] = [];
    for (const file of walk(join(ROOT, "src"))) {
      const rel = relPath(ROOT, file);
      if (rel.endsWith("feature-barrel-surface.test.ts")) continue;
      const text = readFileSync(file, "utf8");
      for (const spec of featureSpecifiers(text, file)) {
        const parts = spec.split("/"); // ["@", "features", "<f>", ...rest]
        const feature = parts[2] as (typeof BARRELED_FEATURES)[number];
        if (!BARRELED_FEATURES.includes(feature)) continue;
        if (rel.startsWith(`src/features/${feature}/`)) continue; // intra-feature
        const rest = parts.slice(3);
        if (rest.length === 0) continue;                          // barrel raíz
        if (rest.length === 1 && ALLOWED_SUBLAYER.test(rest[0])) continue;
        if (rest[0] === "routes") continue;                       // superficie lazy
        if ((BASELINE[rel] ?? []).includes(spec)) continue;       // burn-down
        offenders.push(`${rel} -> ${spec}`);
      }
    }
    expect(offenders, offenders.join("\n")).toEqual([]);
  }, 45_000);
});
