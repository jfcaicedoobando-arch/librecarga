/**
 * Guardrail del fix CI/RLS: el wrapper v1 de portal_solicitar_cotizacion queda
 * SECURITY INVOKER (sin privilegios propios) y sigue delegando en v2, que
 * conserva SECURITY DEFINER con ancla tenant (client_users / organization_id).
 */
import { describe, expect, it } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("portal_solicitar_cotizacion v1 · wrapper SECURITY INVOKER", () => {
  const v1 = extractBaselineFunction("portal_solicitar_cotizacion");
  const aclV1 = extractBaselineAclLines("portal_solicitar_cotizacion").join("\n");

  it("la última redefinición de v1 es SECURITY INVOKER", () => {
    expect(v1.header).not.toContain("SECURITY DEFINER");
    expect(v1.body).not.toContain("SECURITY DEFINER");
  });

  it("v1 sigue delegando en v2 con IDs NULL y sin duplicar reglas", () => {
    expect(v1.body).toMatch(
      /FROM public\.portal_solicitar_cotizacion_v2\([\s\S]*NULL::uuid, NULL::uuid/,
    );
    expect(v1.body).not.toMatch(/check_ratelimit|client_users/);
  });

  it("conserva search_path y permisos canónicos (sin anon)", () => {
    expect(v1.header).toContain("SET search_path TO 'public'");
    expect(aclV1).toMatch(
      /REVOKE ALL ON FUNCTION public\.portal_solicitar_cotizacion\([^)]*\) FROM PUBLIC;/,
    );
    expect(aclV1).toMatch(
      /GRANT ALL ON FUNCTION public\.portal_solicitar_cotizacion\([^)]*\) TO authenticated;/,
    );
    expect(aclV1).toMatch(
      /GRANT ALL ON FUNCTION public\.portal_solicitar_cotizacion\([^)]*\) TO service_role;/,
    );
    expect(aclV1).not.toMatch(/TO anon;/);
  });

  it("v2 se mantiene SECURITY DEFINER con ancla tenant", () => {
    const v2 = extractBaselineFunction("portal_solicitar_cotizacion_v2");
    expect(v2.header).toContain("SECURITY DEFINER");
    expect(v2.body).toMatch(/FROM public\.client_users/);
    expect(v2.body).toMatch(/organization_id/);
  });
});
