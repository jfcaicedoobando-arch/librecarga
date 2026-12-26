/**
 * Guardrail V-1 (Ola E · auditoría visual) — escala tipográfica semántica.
 *
 * El contrato tipográfico del ERP vive en `tailwind.config.ts`:
 *   text-display  → títulos de página (vía PageHeader / DetailHeader)
 *   text-body     → cuerpo por defecto (14 px)
 *   text-body-sm  → cuerpo denso: celdas, listas compactas (13 px)
 *   text-label    → micro-copy, chips y badges (12 px)
 *
 * Los módulos ya migrados no pueden reintroducir los escalones crudos de
 * Tailwind (`text-sm` / `text-xs`), porque son los que hacían que el mismo rol
 * de texto se viera distinto entre pantallas.
 *
 * Cómo crecer: al migrar un módulo nuevo, agrégalo a `MODULOS_MIGRADOS`.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { walk, relPath } from "../../../scripts/lib/walk";

const ROOT = resolve(__dirname, "../../..");

/** Módulos con contrato tipográfico ya homologado (sólo puede crecer). */
const MODULOS_MIGRADOS: readonly string[] = [
  "src/features/embarques",
  "src/features/facturacion",
  "src/features/tesoreria",
  "src/features/portal",
  "src/features/crm",
  "src/features/dashboard",
  "src/features/dashboardEjecutivo",
  "src/features/cxp",
  "src/features/cotizacion",
  "src/features/admin",
  "src/features/auditoria",
  "src/features/proformas",
  "src/features/costeo",
  "src/features/proveedor",
  // Ola C · C.1 — primitivas compartidas selladas: un badge y su celda vecina
  // ya no pueden tener el mismo rol con distinta fuente.
  "src/components/shared",
  "src/components/ui",
  // Ola ERP Design-System — homologación tipográfica completa.
  "src/features/configuracion",
  "src/features/anticipos-proveedor",
  "src/features/bandejas",
  "src/features/compras",
  "src/features/cliente",
  "src/features/comisiones",
  "src/features/contabilidad",
  "src/features/portal-agente",
  "src/features/portal-broker",
  "src/features/profit",
  "src/features/presupuesto",
  "src/features/reportes",
  "src/features/cxc",
  "src/features/cobranza",
  "src/features/operaciones",
  "src/features/almacenaje",
  "src/features/expediente",
  "src/features/catalogos",
  "src/features/onboarding",
  "src/features/auth",
  "src/features/legal",
  "src/components/layout",
  // Ronda 3 (PR #734) — módulos restantes sellados.
  "src/components/empty",
  "src/components/feedback",
  "src/features/notificaciones",
  "src/features/search",
  "src/features/dev",
  // Ronda 7 — marketing público sellado (22/22 archivos migrados).
  "src/features/marketing",
  // Ronda 6 — infraestructura compartida sellada (.ts + .tsx).
  "src/lib",
  "src/hooks",
  "src/routes",
  "src/App.tsx",
];

/** Escalones crudos de Tailwind prohibidos en los módulos migrados. */
const CRUDO = /\btext-(sm|xs)\b/;

/** Clases fantasma que no existen en tailwind.config.ts. */
const INEXISTENTE = /\btext-(caption|page|h[1-6])\b/;

/** Tamaños sub-escala o arbitrarios en px prohibidos fuera de src/pdf. */
const ARBITRARIO = /\btext-(?:3xs|\[\d+(?:\.\d+)?px\])\b/;

function archivosDelModulo(modulo: string): string[] {
  const full = join(ROOT, modulo);
  if (!existsSync(full)) return [];
  if (statSync(full).isFile()) return /\.(ts|tsx)$/.test(full) ? [full] : [];
  const out: string[] = [];
  for (const f of walk(full, {
    excludeDirs: ["__tests__", "node_modules"],
    excludeFileRe: /\.(test|spec)\.tsx?$/,
  })) {
    if (!/\.(ts|tsx)$/.test(f)) continue;
    out.push(f);
  }
  return out;
}

describe("architecture — tipografía semántica (V-1)", () => {
  it.each(MODULOS_MIGRADOS)("%s no usa text-sm ni text-xs", (modulo) => {
    const violaciones: string[] = [];
    for (const f of archivosDelModulo(modulo)) {
      const rel = relPath(ROOT, f);
      if (rel.startsWith("src/pdf/") || rel.startsWith("src/generators/")) continue;
      const lineas = readFileSync(f, "utf8").split("\n");
      for (let i = 0; i < lineas.length; i++) {
        if (/^\s*(\/\/|\*|\/\*)/.test(lineas[i])) continue;
        if (CRUDO.test(lineas[i])) {
          violaciones.push(`${rel}:${i + 1}`);
        }
      }
    }
    expect(
      violaciones,
      "Escalones crudos de Tailwind detectados. Usa text-body (cuerpo),\n" +
        "text-body-sm (denso) o text-label (micro-copy).\n\n" +
        violaciones.join("\n"),
    ).toEqual([]);
  });

  it("ningún archivo usa clases tipográficas inexistentes (text-caption, text-page, text-h1..h6)", () => {
    const violaciones: string[] = [];
    for (const f of walk(join(ROOT, "src"), {
      excludeDirs: ["__tests__", "node_modules"],
      excludeFileRe: /\.(test|spec)\.tsx?$/,
    })) {
      if (!f.endsWith(".tsx")) continue;
      const lineas = readFileSync(f, "utf8").split("\n");
      for (let i = 0; i < lineas.length; i++) {
        if (INEXISTENTE.test(lineas[i])) {
          violaciones.push(`${relPath(ROOT, f)}:${i + 1}`);
        }
      }
    }
    expect(
      violaciones,
      "Clases tipográficas inexistentes detectadas. Usa los tokens semánticos\n" +
        "del design system (text-label, text-body-sm, SectionHeading, text-subsection, etc.).\n\n" +
        violaciones.join("\n"),
    ).toEqual([]);
  });

  it("ningún archivo fuera de src/pdf usa text-3xs ni text-[Npx]", () => {
    const violaciones: string[] = [];
    for (const f of walk(join(ROOT, "src"), {
      excludeDirs: ["__tests__", "node_modules"],
      excludeFileRe: /\.(test|spec)\.tsx?$/,
    })) {
      if (!/\.(ts|tsx)$/.test(f)) continue;
      const rel = relPath(ROOT, f);
      if (rel.startsWith("src/pdf/")) continue;
      const lineas = readFileSync(f, "utf8").split("\n");
      for (let i = 0; i < lineas.length; i++) {
        if (ARBITRARIO.test(lineas[i])) {
          violaciones.push(`${rel}:${i + 1}`);
        }
      }
    }
    expect(
      violaciones,
      "Tamaños text-3xs o arbitrarios text-[Npx] detectados fuera de src/pdf.\n" +
        "Usa tokens semánticos (text-label, text-overline, text-body-sm, etc.).\n\n" +
        violaciones.join("\n"),
    ).toEqual([]);
  });
});
