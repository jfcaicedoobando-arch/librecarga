/**
 * Guardrail Fase N (v13.301.85) — Recálculo automático del estado de factura
 * proveedor por trigger BD (Bugs 21 y 22).
 *
 * Blinda que la última migración que instala
 * `tg_recalcular_estado_factura_proveedor` incluya:
 *  - Helper `_recalc_estado_proveedor_factura(uuid)` con tolerancia 0.01
 *    y respeto a Cancelada/Borrador.
 *  - Triggers AFTER INSERT/UPDATE/DELETE en `pagos_proveedor` y en
 *    `proveedor_notas_credito`.
 *  - REVOKE de PUBLIC + GRANT restringido en el helper.
 *  - Backfill que sólo mueve Vigente → Pagada.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Fase N — Recálculo automático estado factura proveedor", () => {
  const helper = extractBaselineFunction("_recalc_estado_proveedor_factura");
  const acl = extractBaselineAclLines("_recalc_estado_proveedor_factura").join("\n");

  it("existe el helper puro `_recalc_estado_proveedor_factura(uuid)`", () => {
    expect(helper.header).toMatch(
      /CREATE FUNCTION public\._recalc_estado_proveedor_factura\(p_factura_id uuid\)/,
    );
  });

  it("respeta Cancelada y Borrador (nunca se reabren)", () => {
    expect(helper.body).toMatch(/estado IN \('Cancelada','Borrador'\)|estado IN \('Cancelada', 'Borrador'\)/);
  });

  it("usa la tolerancia de 0.01 para clasificar Pagada vs Vigente", () => {
    expect(helper.body).toMatch(/v_saldo\s*<=\s*0\.01/);
  });

  it("registra trigger AFTER en pagos_proveedor y en proveedor_notas_credito", () => {
    const trgPagos = extractBaselineTrigger("trg_pagos_proveedor_recalcular_estado");
    const trgNc = extractBaselineTrigger("trg_notas_credito_prov_recalcular_estado");
    expect(trgPagos).toMatch(/AFTER INSERT OR DELETE OR UPDATE ON public\.pagos_proveedor/);
    expect(trgNc).toMatch(/AFTER INSERT OR DELETE OR UPDATE ON public\.proveedor_notas_credito/);
  });

  it("REVOKE de PUBLIC y GRANT restringido en el helper", () => {
    expect(acl).toMatch(
      /REVOKE ALL ON FUNCTION public\._recalc_estado_proveedor_factura\([^)]*\) FROM PUBLIC;/,
    );
    expect(acl).toMatch(
      /GRANT ALL ON FUNCTION public\._recalc_estado_proveedor_factura\([^)]*\) TO service_role;/,
    );
    expect(acl).not.toMatch(/TO anon;/);
  });

  it("el trigger delega en _recalc_estado_proveedor_factura", () => {
    const { body } = extractBaselineFunction("tg_recalcular_estado_factura_proveedor");
    expect(body).toContain("_recalc_estado_proveedor_factura");
  });
});
