import { describe, it, expect } from "vitest";
import { resolveLandingRoute } from "@/features/auth/domain/auth";
import { getInicioPorRol } from "@/lib/access/getInicioPorRol";

describe("resolveLandingRoute", () => {
  it("super_admin → /admin", () => {
    expect(resolveLandingRoute("super_admin")).toBe("/admin");
  });
  it("cliente → /portal", () => {
    expect(resolveLandingRoute("cliente")).toBe("/portal");
  });
  it("operador/admin/viewer → /inicio", () => {
    expect(resolveLandingRoute("operador")).toBe("/inicio");
    expect(resolveLandingRoute("admin")).toBe("/inicio");
    expect(resolveLandingRoute("viewer")).toBe("/inicio");
  });
  it("null → /inicio", () => {
    expect(resolveLandingRoute(null)).toBe("/inicio");
  });
  it("getInicioPorRol redirige cada rol a su inicio", () => {
    expect(getInicioPorRol("cliente")).toBe("/portal");
    expect(getInicioPorRol("agente_carga")).toBe("/agente");
    expect(getInicioPorRol("broker")).toBe("/broker");
    expect(getInicioPorRol("super_admin")).toBe("/admin");
    expect(getInicioPorRol("operador")).toBe("/inicio");
    expect(getInicioPorRol(null)).toBe("/inicio");
  });
});
