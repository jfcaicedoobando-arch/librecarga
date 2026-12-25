/**
 * Guardrail de arquitectura — prohibido usar inputs nativos de fecha/hora/mes
 * (`type="date"`, `type="datetime-local"`, `type="month"`) e importar
 * `@/components/ui/calendar` fuera de `src/components/ui/**`.
 *
 * Usa los primitivos canónicos del design system:
 *   • `<DatePickerMx />` para fechas (DD/MM/AAAA)
 *   • `<DateTimePickerMx />` para fechas con hora
 *   • `<MonthPickerMx />` para periodos mensuales (MM/AAAA)
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { walk, relPath } from "../../../scripts/lib/walk";

const ROOT = resolve(__dirname, "../../..");

const RAW_DATE_TYPE_RE =
  /\btype\s*=\s*(?:\{\s*)?["'](?:date|datetime-local|month)["'](?:\s*\})?/;

const CALENDAR_IMPORT_RE =
  /(?:from|import\s*\()\s*["']@\/components\/ui\/calendar["']/;

/** Quita comentarios preservando saltos de línea para reportar la línea exacta. */
function sinComentarios(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, "$1");
}

function esTestOSetup(rel: string): boolean {
  return (
    rel.startsWith("src/test/") ||
    rel.includes("/__tests__/") ||
    /\.(test|spec)\.tsx?$/.test(rel)
  );
}

describe("architecture — no raw date/month inputs or direct Calendar imports", () => {
  it('ningún .tsx en src/ usa type="date", type="datetime-local" ni type="month"', () => {
    const violations: string[] = [];
    for (const f of walk(join(ROOT, "src"), {
      exts: ["tsx"],
      excludeDirs: ["__tests__", "node_modules"],
      excludeFileRe: /\.(test|spec)\.tsx$/,
    })) {
      const rel = relPath(ROOT, f);
      if (esTestOSetup(rel)) continue;
      const lines = sinComentarios(readFileSync(f, "utf8")).split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (RAW_DATE_TYPE_RE.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(
      violations,
      `Inputs nativos de fecha/hora/mes detectados. Migra a DatePickerMx,\n` +
        `DateTimePickerMx o MonthPickerMx según corresponda.\n\n` +
        violations.join("\n"),
    ).toEqual([]);
  });

  it("nadie fuera de src/components/ui/ importa @/components/ui/calendar", () => {
    const violations: string[] = [];
    for (const f of walk(join(ROOT, "src"), {
      exts: ["ts", "tsx"],
      excludeDirs: ["__tests__", "node_modules"],
      excludeFileRe: /\.(test|spec)\.tsx?$/,
    })) {
      const rel = relPath(ROOT, f);
      if (esTestOSetup(rel)) continue;
      if (rel.startsWith("src/components/ui/")) continue;
      const lines = sinComentarios(readFileSync(f, "utf8")).split(/\r?\n/);
      lines.forEach((line, idx) => {
        if (CALENDAR_IMPORT_RE.test(line)) {
          violations.push(`${rel}:${idx + 1}: ${line.trim()}`);
        }
      });
    }
    expect(
      violations,
      `Importaciones directas de @/components/ui/calendar detectadas fuera de\n` +
        `src/components/ui/. Usa DatePickerMx / DateTimePickerMx / MonthPickerMx.\n\n` +
        violations.join("\n"),
    ).toEqual([]);
  });
});
