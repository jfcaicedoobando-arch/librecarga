/**
 * Regresión R220 — un expediente Cancelado no puede contarse como demora.
 *
 * El CASE de `estado_real` derivaba el estado por ETD/ETA cuando el estado
 * guardado no era uno de los avanzados: un Cancelado con ETA vencida terminaba
 * como 'Arribo' y entraba a las alertas de demora (ELIMP00353). El filtro
 * `NOT IN ('Cancelado')` corría DESPUÉS de la derivación, así que no ayudaba.
 *
 * Este guardrail exige que:
 *  - las funciones de alerta (`embarques_alertas_ids`, `sidebar_alert_counts`)
 *    excluyan Cancelado/Borrador en la rama de demora, y
 *  - las funciones con `estado_real` materializado preserven 'Cancelado'.
 */
import { describe, expect, it } from "vitest";
import { extractBaselineFunction, readBaselineSql } from "@/test/helpers/baselineSql";

describe("alertas de demora: Cancelado nunca deriva a Arribo", () => {
  it("las funciones de alerta excluyen Cancelado y Borrador", () => {
    for (const fn of ["sidebar_alert_counts", "embarques_alertas_ids"]) {
      const { body } = extractBaselineFunction(fn);
      expect(body).toMatch(/AND e\.estado::text NOT IN \('Cancelado','Borrador'\)/);
    }
  });

  it("estado_real preserva Cancelado sin derivar a Arribo por ETD/ETA", () => {
    const sql = readBaselineSql();
    expect(sql).toContain("e.estado::text AS estado_real");
    expect(sql).not.toMatch(/THEN\s+'Arribo'[\s\S]{0,120}AS\s+estado_real/);
  });
});
