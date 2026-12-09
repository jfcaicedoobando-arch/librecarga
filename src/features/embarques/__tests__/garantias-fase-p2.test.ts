/**
 * Guardrail Fase P.2 (v13.301.88) — Garantías re-evaluables (state machine).
 *
 * Blinda que la migración P.2 incluya:
 *  - Función `transicion_garantia_valida` con el grafo dirigido.
 *  - Trigger `trg_garantia_transicion_valida` sobre embarque_garantias_contenedor.
 *  - Trigger `trg_garantia_congelar_monto` para bloquear cambios de monto.
 *  - Trigger `trg_garantia_fechas_requeridas` para validar fechas y monto > 0.
 *  - Tabla `embarque_garantias_historial` con GRANTs, RLS y policies scoped por org.
 *  - Trigger `trg_garantia_historial` (AFTER) sobre embarque_garantias_contenedor.
 *  - RPC `set_garantia_estado` SECURITY DEFINER + REVOKE PUBLIC + GRANT restringido.
 */
import { describe, it, expect } from "vitest";
import {
  extractBaselineAclLines,
  extractBaselineFunction,
  extractBaselinePolicies,
  extractBaselineTable,
  extractBaselineTrigger,
  readBaselineSql,
} from "@/test/helpers/baselineSql";

describe("Fase P.2 — Garantías re-evaluables (v13.301.88)", () => {
  const baseline = readBaselineSql();
  const transicion = extractBaselineFunction("transicion_garantia_valida");
  const rpcVigente = extractBaselineFunction("set_garantia_estado");
  const aclVigente = extractBaselineAclLines("set_garantia_estado").join("\n");

  it("define la función transicion_garantia_valida con el grafo dirigido", () => {
    expect(transicion.header).toMatch(/CREATE FUNCTION public\.transicion_garantia_valida/);
    const lower = transicion.body.toLowerCase();
    expect(lower).toContain("'pendiente'");
    expect(lower).toContain("'depositado'");
    expect(lower).toContain("'liberado'");
    expect(lower).toContain("'retenido'");
  });

  it("instala trigger de transición válida", () => {
    const trg = extractBaselineTrigger("trg_garantia_transicion_valida");
    expect(trg).toContain("embarque_garantias_contenedor");
  });

  it("instala trigger que congela el monto una vez depositada/retenida/liberada", () => {
    const trg = extractBaselineTrigger("trg_garantia_congelar_monto");
    expect(trg).toContain("embarque_garantias_contenedor");
    expect(baseline.toLowerCase()).toContain("lc_garantia_monto_congelado");
  });

  it("instala trigger de fechas y monto requeridos", () => {
    const trg = extractBaselineTrigger("trg_garantia_fechas_requeridas");
    expect(trg).toContain("embarque_garantias_contenedor");
    const lower = baseline.toLowerCase();
    expect(lower).toContain("lc_garantia_fecha_deposito_requerida");
    expect(lower).toContain("lc_garantia_fecha_liberacion_requerida");
    expect(lower).toContain("lc_garantia_monto_requerido");
  });

  it("crea la tabla embarque_garantias_historial append-only con grants, RLS y policies scoped por org", () => {
    const tbl = extractBaselineTable("embarque_garantias_historial");
    expect(tbl).toContain("garantia_id");
    const acl = extractBaselineAclLines("embarque_garantias_historial").join("\n");
    expect(acl).toMatch(/GRANT SELECT\b.*ON TABLE public\.embarque_garantias_historial TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON TABLE public\.embarque_garantias_historial TO service_role;/);
    expect(baseline).toMatch(
      /ALTER TABLE public\.embarque_garantias_historial ENABLE ROW LEVEL SECURITY;/,
    );
    expect(extractBaselinePolicies("embarque_garantias_historial").length).toBeGreaterThan(0);
  });

  it("instala trigger AFTER que registra el historial", () => {
    const trg = extractBaselineTrigger("trg_garantia_historial");
    expect(trg).toMatch(/AFTER[\s\S]*embarque_garantias_contenedor/);
  });

  it("expone set_garantia_estado como RPC SECURITY DEFINER con search_path fijo", () => {
    expect(rpcVigente.header).toContain("SECURITY DEFINER");
    expect(rpcVigente.header).toContain("SET search_path TO 'public'");
  });

  it("revoca PUBLIC y concede EXECUTE sólo a authenticated y service_role", () => {
    expect(aclVigente).toMatch(/REVOKE ALL ON FUNCTION public\.set_garantia_estado\([^)]*\) FROM PUBLIC;/);
    expect(aclVigente).toMatch(/GRANT ALL ON FUNCTION public\.set_garantia_estado\([^)]*\) TO authenticated;/);
    expect(aclVigente).toMatch(/GRANT ALL ON FUNCTION public\.set_garantia_estado\([^)]*\) TO service_role;/);
    expect(aclVigente).not.toMatch(/TO anon;/);
  });

  it("valida roles permitidos (admin, admin_org, operador, super_admin)", () => {
    expect(rpcVigente.body).toMatch(/lc_garantia_sin_rol/i);
    expect(rpcVigente.body).toContain("'admin'");
    expect(rpcVigente.body).toContain("'operador'");
    expect(rpcVigente.body).toContain("'super_admin'");
  });
});
