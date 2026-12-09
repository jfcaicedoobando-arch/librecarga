/**
 * Guardrail Fase D (v13.301.73) — definición única de "factura viva" con NCs.
 *
 * v13.823.299: la arquitectura evolucionó. El cálculo canónico vive en
 * `_saldo_factura_calc(uuid)` (helper SECURITY DEFINER sin ACL) y las
 * envolturas `saldo_factura(uuid)` / `saldo_factura_bruto(uuid)` añaden la
 * validación de tenencia multi-tenant/portal. Este test blinda ese contrato.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineFunction,
  extractBaselineTrigger,
} from "@/test/helpers/baselineSql";

describe("Fase D — saldo_factura + NCs en cierre y cobro", () => {
  const calc = extractBaselineFunction("_saldo_factura_calc");
  const acl = extractBaselineFunction("saldo_factura");
  const bruto = extractBaselineFunction("saldo_factura_bruto");
  const validar = extractBaselineFunction("validar_cierre_embarque");
  const recalc = extractBaselineFunction("recalcular_estado_factura");

  it("existe el cálculo canónico _saldo_factura_calc(uuid)", () => {
    expect(calc.header).toMatch(
      /CREATE FUNCTION public\._saldo_factura_calc\(p_factura_id uuid\)/,
    );
  });

  it("saldo_factura y saldo_factura_bruto delegan en _saldo_factura_calc", () => {
    expect(acl.body).toMatch(/RETURN public\._saldo_factura_calc\(p_factura_id\);/);
    expect(bruto.body).toMatch(/RETURN public\._saldo_factura_calc\(p_factura_id\);/);
  });

  it("_saldo_factura_calc devuelve 0 sólo para estados terminales Cancelada/Sustituida", () => {
    expect(calc.body).toMatch(
      /IF v_estado IN \('Cancelada', 'Sustituida'\) THEN RETURN 0;/,
    );
  });

  it("_saldo_factura_calc excluye pagos cuyo REP fue cancelado ante el SAT", () => {
    expect(calc.body).toMatch(/AND NOT public\.pago_rep_anulado\(p\.estado_rep\)/);
  });

  it("_saldo_factura_calc resta NC Timbrada/Aplicada no borradas de la misma factura", () => {
    expect(calc.body).toContain(
      "FROM public.factura_notas_credito nc\n" +
      "  WHERE nc.factura_id = p_factura_id\n" +
      "    AND nc.deleted_at IS NULL\n" +
      "    AND nc.estado IN ('Timbrada','Aplicada');",
    );
    expect(calc.body).toMatch(
      /RETURN COALESCE\(v_total, 0\) - COALESCE\(v_pagos, 0\) - COALESCE\(v_ncs, 0\);/,
    );
  });

  it("validar_cierre_embarque regla cxc_cobrada evalúa saldo por moneda", () => {
    const inicioCxc = validar.body.indexOf("WITH facturas_cxc AS");
    const cxcSql = validar.body.slice(
      inicioCxc,
      validar.body.indexOf("SELECT COUNT(*), COALESCE(array_agg(pf.id)", inicioCxc),
    );
    expect(cxcSql).toMatch(/public\.saldo_factura\(f\.id\)/);
    expect(cxcSql).toMatch(/GREATEST\(ROUND\(f\.saldo_exacto,2\),0\)/);
    expect(cxcSql).toMatch(/WHERE \(m->>'saldo'\)::numeric > 0\)/);
    expect(cxcSql).toMatch(/f\.estado='Pagada' AND NOT f\.tiene_pago_activo THEN 0/);
    expect(cxcSql).toMatch(/NOT public\.pago_rep_anulado\(px\.estado_rep\)/);
    expect(validar.body).toMatch(/'notas_credito',\s*notas_credito/);
    expect(validar.body).toMatch(/'saldo',\s*GREATEST\(saldo,0\)/);
  });

  it("cierre y cobro excluyen Sustituida y Borrador (no solo Cancelada)", () => {
    expect(validar.body).toMatch(
      /f\.estado NOT IN \('Cancelada',?\s*'Sustituida',?\s*'Borrador'\)/,
    );
  });

  it("recalcular_estado_factura usa saldo_factura_bruto y excluye pagos anulados", () => {
    expect(recalc.body).toMatch(/v_saldo := public\.saldo_factura_bruto\(v_factura_id\);/);
    expect(recalc.body).toMatch(/COALESCE\(estado_rep, ''\) <> 'Cancelado'/);
  });

  it("recalcular_estado_factura no muta estados terminales", () => {
    expect(recalc.body).toMatch(
      /IF v_estado_actual IN \('Cancelada', 'Borrador', 'Sustituida'\) THEN/,
    );
  });

  it("registra trigger espejo sobre factura_notas_credito para recalcular estado", () => {
    const trg = extractBaselineTrigger("trg_recalcular_estado_factura_nc");
    expect(trg).toMatch(/ON public\.factura_notas_credito/);
    expect(trg).toMatch(/EXECUTE FUNCTION public\.recalcular_estado_factura\(\)/);
  });

  it("recalcular_estado_factura promueve a Pagada cuando ROUND(saldo, 2) <= 0", () => {
    expect(recalc.body).toMatch(/ROUND\(v_saldo,\s*2\)\s*<=\s*0/);
    expect(recalc.body).toMatch(/'Pagada'/);
  });
});
