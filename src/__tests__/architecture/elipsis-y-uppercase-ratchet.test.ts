/**
 * Ola G · candados de micro-tipografía.
 *
 * 1. Elipsis: en textos de interfaz se usa el carácter tipográfico "…" y no
 *    tres puntos ASCII. Ya se migraron los strings de UI; este candado evita
 *    que vuelvan a aparecer en literales de texto de `.tsx`.
 * 2. Etiquetas en MAYÚSCULAS: el estándar del design system para labels de KPI
 *    es sin `uppercase`. Se congela el conteo actual (ratchet) para que el
 *    código nuevo no reintroduzca la deuda.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { sync as globSync } from "fast-glob";

const ARCHIVOS_UI = () =>
  globSync("src/**/*.tsx", {
    ignore: ["**/__tests__/**", "**/*.test.tsx", "src/test/**"],
  });

/** Literal entre comillas dobles, simples o template literal que termina en "..." (no rutas ni comentarios). */
const ELIPSIS_ASCII = /(["'`])([^"'`\n{}<>/\\$]*[A-Za-zÁÉÍÓÚáéíóúñ][^"'`\n{}<>/\\$]*)\.\.\.\1/g;

/** Texto JSX visible que termina en "..." antes de una etiqueta de cierre. */
const ELIPSIS_JSX = />([^<>\n{}]*[A-Za-zÁÉÍÓÚáéíóúñ][^<>\n{}]*)\.\.\.\s*</g;

function sinComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/[^\n]*/gm, "");
}

function archivosConElipsisAscii(): Record<string, number> {
  const resultado: Record<string, number> = {};
  for (const archivo of ARCHIVOS_UI()) {
    const limpio = sinComentarios(readFileSync(archivo, "utf8"));
    const ocurrencias = (limpio.match(ELIPSIS_ASCII)?.length ?? 0) + (limpio.match(ELIPSIS_JSX)?.length ?? 0);
    if (ocurrencias > 0) resultado[archivo] = ocurrencias;
  }
  return resultado;
}

function contarUppercase(): number {
  let total = 0;
  for (const archivo of ARCHIVOS_UI()) {
    total += readFileSync(archivo, "utf8").match(/\buppercase\b/g)?.length ?? 0;
  }
  return total;
}

/**
 * Ola 5 · RN-1 — holgura documentada: el tope es la deuda congelada + 10.
 * Sin holgura, cualquier PR inocente rompía CI. Plan: bajar el tope cada
 * trimestre a `deuda_actual + 10` conforme se migran archivos.
 */
/**
 * Ola 3 · O3.5 — la deuda bajó de 146 a 131 al adoptar `text-overline` en
 * las micro-etiquetas manuales de CxP, admin, costeo, cotización y
 * anticipos.
 * Ola ERP Design-System — bajó de 131 a 85 (R1), 67 (R2), 66 (R6) y 65 (R7) al
 * completar la migración de micro-etiquetas a `text-overline`. Mantén este
 * número igual al conteo real al migrar más.
 */
const DEUDA_CONGELADA = 65;
const HOLGURA = 10;
const MAX_UPPERCASE = DEUDA_CONGELADA + HOLGURA;

describe("arquitectura · micro-tipografía", () => {
  it('no usa "..." ASCII en textos de interfaz (usa "…")', () => {
    const infractores = archivosConElipsisAscii();
    expect(
      infractores,
      `Usa el carácter "…" en lugar de tres puntos en textos de UI. Archivos: ${JSON.stringify(infractores, null, 2)}`,
    ).toEqual({});
  });

  it(`no supera ${MAX_UPPERCASE} usos de "uppercase" (labels de KPI van sin mayúsculas)`, () => {
    expect(contarUppercase()).toBeLessThanOrEqual(MAX_UPPERCASE);
  });

  it("mantiene el tope de uppercase sincronizado (si migraste archivos, baja el tope)", () => {
    expect(
      DEUDA_CONGELADA - contarUppercase(),
      "Hay margen de sobra en el ratchet de uppercase: ajusta DEUDA_CONGELADA al conteo real.",
    ).toBeLessThanOrEqual(HOLGURA);
  });
});
