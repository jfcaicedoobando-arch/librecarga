/**
 * Guardrail Fase O (v13.301.86) — Validaciones de cuadre y consistencia al
 * aprobar facturas de proveedor (Bug 23).
 *
 * Blinda que la migración que instala `_cxp_validar_aprobacion` incluya:
 *  - Función SECURITY DEFINER con search_path fijo.
 *  - Validaciones: cuadre subtotal vs conceptos con tolerancia 0.01, embarque
 *    no cancelado, misma organización, y UUID SAT verificado.
 *  - REVOKE de PUBLIC/anon + GRANT restringido a authenticated y service_role.
 *  - La función pública pasa la decisión, el actor y su empresa al motor común.
 *    supabase/tests/mcp_operaciones_embarque.sql comprueba la validación en ese motor.
 *
 * v13.823.299: la función se redefinió con un parámetro adicional (justificación)
 * en una migración posterior; los permisos canónicos quedaron en la migración
 * inmediatamente anterior. Por eso separamos la búsqueda de definición y la
 * búsqueda de permisos.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("Fase O — Validación de aprobación CxP", () => {
  const { full: sql } = extractBaselineFunction("_cxp_validar_aprobacion");
  const permsSql = extractBaselineAclLines("_cxp_validar_aprobacion").join("\n");

  it("declara la función `_cxp_validar_aprobacion(uuid)` como SECURITY DEFINER", () => {
    expect(sql).toMatch(
      /CREATE FUNCTION public\._cxp_validar_aprobacion\(\s*p_factura_id uuid(,[\s\S]*?)?\)[\s\S]*?SECURITY DEFINER/,
    );
  });

  it("fija search_path a public", () => {
    expect(sql).toMatch(/SET search_path (=|TO) '?public'?/);
  });

  it("valida cuadre subtotal vs conceptos con tolerancia por cantidad", () => {
    expect(sql).toMatch(/LC_CXP_DESCUADRE/);
    // v13.617.0: tolerancia = max(0.01, 0.005 × unidades) para absorber el
    // redondeo del precio unitario del CFDI en cantidades altas.
    expect(sql).toMatch(/GREATEST\(0\.01, 0\.005/);
    expect(sql).toMatch(/> v_tolerancia/);
  });


  it("exige captura de conceptos antes de aprobar", () => {
    expect(sql).toMatch(/LC_CXP_SIN_CONCEPTOS/);
  });

  it("bloquea embarques cancelados y valida organización", () => {
    expect(sql).toMatch(/LC_CXP_EMBARQUE_CANCELADO/);
    expect(sql).toMatch(/LC_CXP_EMBARQUE_ORG_MISMATCH/);
  });

  it("exige uuid_verificado cuando hay uuid_fiscal", () => {
    expect(sql).toMatch(/LC_CXP_UUID_NO_VERIFICADO/);
    expect(sql).toMatch(/uuid_verificado/);
  });

  // Auditoría 2026-08-28 · Hallazgo 2: `_cxp_validar_aprobacion` es un helper
  // interno; sólo lo invoca `aprobar_factura_proveedor` (SECURITY DEFINER, corre
  // como dueño). Por eso `authenticated` ya NO tiene EXECUTE.
  it("revoca EXECUTE de PUBLIC/anon/authenticated y otorga sólo a service_role", () => {
    expect(permsSql).toMatch(
      /REVOKE ALL ON FUNCTION public\._cxp_validar_aprobacion\([^)]*\) FROM PUBLIC;/,
    );
    expect(permsSql).toMatch(
      /GRANT ALL ON FUNCTION public\._cxp_validar_aprobacion\([^)]*\) TO service_role;/,
    );
    expect(permsSql).not.toMatch(/TO anon;/);
    expect(permsSql).not.toMatch(/TO authenticated;/);
  });

  it("aprobar_factura_proveedor delega la decisión al motor de CxP con actor y empresa de sesión", () => {
    const { body: wrapperSql } = extractBaselineFunction("aprobar_factura_proveedor");
    expect(wrapperSql).toMatch(
      /RETURN mcp_privado\.aprobar_compra\(p_id,\s*p_aprobar,\s*p_motivo,\s*p_expected_updated_at,\s*auth\.uid\(\),\s*public\.org_scope\(\)\)/,
    );
  });
});
