/**
 * Etapa 4 · guardrail de la migración que agrega identidad de puerto a
 * `crm_oportunidades`: columnas nullable con FK a `puertos`, CHECK de puertos
 * distintos y SIN backfill heurístico de históricos.
 */
import { describe, expect, it } from "vitest";
import { extractBaselineTable, readBaselineSql } from "@/test/helpers/baselineSql";

describe("crm_oportunidades · identidad opcional de puerto", () => {
  const tbl = extractBaselineTable("crm_oportunidades");
  const baseline = readBaselineSql();

  it("agrega ambas columnas nullable con FK ON DELETE SET NULL", () => {
    for (const col of ["puerto_origen_id", "puerto_destino_id"]) {
      expect(tbl).toMatch(new RegExp(`\\b${col} uuid\\b`));
      expect(tbl).not.toMatch(new RegExp(`\\b${col} uuid NOT NULL\\b`));
      expect(baseline).toMatch(
        new RegExp(
          `ALTER TABLE ONLY public\\.crm_oportunidades[\\s\\S]{0,160}FOREIGN KEY \\(${col}\\) REFERENCES public\\.puertos\\(id\\) ON DELETE SET NULL;`,
        ),
      );
    }
  });

  it("exige puertos distintos permitiendo captura parcial", () => {
    expect(tbl).toContain("CONSTRAINT crm_oportunidades_puertos_distintos_chk CHECK");
    expect(tbl).toMatch(
      /puerto_origen_id IS NULL.*puerto_destino_id IS NULL.*puerto_origen_id <> puerto_destino_id/,
    );
  });
});
