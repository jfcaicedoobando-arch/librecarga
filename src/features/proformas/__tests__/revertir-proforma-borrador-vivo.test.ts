/**
 * Guardrail Fase R.7 (Bug 3 residual): la última definición de
 * `revertir_proforma_al_cancelar_sustitucion` NO debe excluir `'Borrador'` al
 * contar facturas vivas — los borradores consumen conceptos y bloquean la
 * liberación de la proforma. Simétrico a lo que ya hace Fase C.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("revertir_proforma_al_cancelar_sustitucion cuenta borradores como vivos", () => {
  const { body: slice } = extractBaselineFunction("revertir_proforma_al_cancelar_sustitucion");

  it("existe al menos una migración que redefine la RPC (borrador-vivo)", () => {
    expect(slice.length).toBeGreaterThan(0);
  });

  it("la última definición NO excluye 'Borrador' del check de facturas vivas", () => {
    expect(slice).toMatch(
      /NOT\s+IN\s*\(\s*'Cancelada'\s*,\s*'Sustituida'\s*\)/i,
    );
    expect(slice).not.toMatch(
      /NOT\s+IN\s*\(\s*'Cancelada'\s*,\s*'Sustituida'\s*,\s*'Borrador'/i,
    );
  });
});
