/**
 * Guardrail Fase K (v13.301.82) — hardening menor.
 *
 * Blinda que `agente_aprobar_tarifa` **no** incluye el rol `operador` en la lista
 * autorizada. Sólo super_admin y roles administrativos/pricing pueden aprobar o
 * rechazar tarifas de agentes de carga.
 */
import { describe, it, expect } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("Fase K — agente_aprobar_tarifa sin operador", () => {
  const { body: fnBody } = extractBaselineFunction("agente_aprobar_tarifa");
  const acl = extractBaselineAclLines("agente_aprobar_tarifa").join("\n");

  it("la última definición no lista 'operador' entre los roles autorizados", () => {
    const match = fnBody.match(/om\.role\s+IN\s*\(([^)]+)\)/);
    expect(match, "no se encontró bloque `om.role IN (...)`").not.toBeNull();
    const roles = match![1];
    expect(roles).not.toMatch(/'operador'/);
    expect(roles).toMatch(/'admin'/);
    expect(roles).toMatch(/'admin_org'/);
    expect(roles).toMatch(/'ejecutivo_pricing'/);
  });

  it("conserva super_admin como bypass", () => {
    expect(fnBody).toMatch(/has_role\(auth\.uid\(\),\s*'super_admin'\)/);
  });

  it("mantiene REVOKE + GRANT authenticated", () => {
    expect(acl).toMatch(/REVOKE ALL ON FUNCTION public\.agente_aprobar_tarifa\([^)]*\) FROM PUBLIC;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.agente_aprobar_tarifa\([^)]*\) TO authenticated;/);
    expect(acl).not.toMatch(/TO anon;/);
  });
});
