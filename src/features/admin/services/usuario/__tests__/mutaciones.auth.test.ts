import { describe, it, expect } from "vitest";
import { resetRedirectUrl } from "../mutaciones.auth";

describe("RBAC-H6 resetRedirectUrl", () => {
  it("devuelve window.location.origin limpio sin ruta /reset-password", () => {
    expect(resetRedirectUrl()).toBe(window.location.origin);
    expect(resetRedirectUrl()).not.toContain("/reset-password");
  });
});
