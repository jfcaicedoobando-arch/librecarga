/**
 * Guardrail Fase R.7 (Bug menor C): trigger que impide soft-delete de proformas
 * en estado `facturada`.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("proforma facturada no admite soft-delete", () => {
  const fn = extractBaselineFunction("enforce_proforma_no_soft_delete_facturada");

  it("define la función guardián", () => {
    expect(fn.header).toMatch(/FUNCTION\s+public\.enforce_proforma_no_soft_delete_facturada/i);
  });

  it("lanza LC_PROFORMA_FACTURADA_NO_ELIMINABLE", () => {
    expect(fn.body).toMatch(/LC_PROFORMA_FACTURADA_NO_ELIMINABLE/);
  });

  it("crea el trigger BEFORE UPDATE OF deleted_at sobre proformas", () => {
    const trg = extractBaselineTrigger("trg_proforma_no_soft_delete_facturada");
    expect(trg).toMatch(/BEFORE\s+UPDATE\s+OF\s+deleted_at\s+ON\s+public\.proformas/i);
  });
});
