/**
 * Guardrail v13.303.14: al eliminar (soft) un embarque huérfano de fiscales, la
 * última definición de `eliminar_embarque_completo` debe limpiar los FKs
 * bidireccionales con la cotización (además de revertir su estado). Sin esto,
 * `cotizaciones.embarque_id` sigue apuntando al embarque fantasma y la UI
 * bloquea la re-conversión.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("eliminar_embarque_completo limpia vínculo con cotización", () => {
  const { body: slice } = extractBaselineFunction("eliminar_embarque_completo");

  it("nulifica cotizaciones.embarque_id cuando no quedan embarques vivos", () => {
    expect(slice).toMatch(
      /UPDATE\s+public\.cotizaciones[\s\S]{0,200}SET[\s\S]{0,200}embarque_id\s*=\s*NULL/i,
    );
  });

  it("nulifica embarques.cotizacion_id del embarque borrado", () => {
    expect(slice).toMatch(
      /UPDATE\s+public\.embarques[\s\S]{0,200}SET[\s\S]{0,200}cotizacion_id\s*=\s*NULL/i,
    );
  });
});
