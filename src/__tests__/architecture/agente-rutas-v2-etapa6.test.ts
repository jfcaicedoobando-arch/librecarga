/**
 * Etapa 6 · guardrail de la migración que agrega identidad global de puertos a
 * las rutas del agente: `get_agente_rutas_v2` devuelve país y UN/LOCODE, conserva
 * el ancla de tenant (agente_users + organization_id) y la v1 no se edita.
 */
import { describe, expect, it } from "vitest";
import { extractBaselineAclLines, extractBaselineFunction } from "@/test/helpers/baselineSql";

describe("get_agente_rutas_v2 · identidad global de puertos", () => {
  const { full: sql } = extractBaselineFunction("get_agente_rutas_v2");
  const acl = extractBaselineAclLines("get_agente_rutas_v2").join("\n");

  it("expone país y UN/LOCODE de ambos puertos", () => {
    for (const col of [
      "puerto_origen_code text",
      "puerto_origen_country text",
      "puerto_destino_code text",
      "puerto_destino_country text",
    ]) {
      expect(sql).toContain(col);
    }
    expect(sql).toMatch(/po\.code AS puerto_origen_code/);
    expect(sql).toMatch(/pd\.country AS puerto_destino_country/);
  });

  it("conserva el ancla real de tenant y el modo de ejecución", () => {
    expect(sql).toContain("public.agente_users");
    expect(sql).toMatch(/a\.organization_id = r\.organization_id/);
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("STABLE");
    expect(sql).toContain("SET search_path TO 'public'");
  });

  it("aplica permisos canónicos (sin PUBLIC ni anon)", () => {
    expect(acl).toMatch(/REVOKE ALL ON FUNCTION public\.get_agente_rutas_v2\(\) FROM PUBLIC;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.get_agente_rutas_v2\(\) TO authenticated;/);
    expect(acl).toMatch(/GRANT ALL ON FUNCTION public\.get_agente_rutas_v2\(\) TO service_role;/);
    expect(acl).not.toMatch(/TO anon;/);
  });

  it("no muta tablas ni datos históricos", () => {
    expect(sql).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/i);
  });

  it("la v1 sigue intacta sin columnas de identidad global de puertos", () => {
    const { full: v1 } = extractBaselineFunction("get_agente_rutas");
    expect(v1).toContain("CREATE FUNCTION public.get_agente_rutas()");
    expect(v1).not.toContain("puerto_origen_code");
  });
});
