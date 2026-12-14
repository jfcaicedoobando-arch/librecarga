import { beforeEach, describe, expect, it, vi } from "vitest";
import { fetchAdminOrganizations, fetchOrganizationsList } from "../organizations";
import { listActiveOrganizations } from "@/services/organization";
import { fetchAvailableUsersSinMembresia } from "../usuario/availableUsers";

const { consulta, tablas, fallo } = vi.hoisted(() => {
  const tablas: Record<string, unknown[]> = {};
  const fallo = { pagina: -1 };
  const consulta = (tabla: string) => ({
    select() { return this; }, order() { return this; }, eq() { return this; },
    range: async (desde: number, hasta: number) => ({
      error: desde === fallo.pagina ? new Error("Fallo en página") : null, data: tablas[tabla].slice(desde, hasta + 1),
    }),
  });
  return { consulta, tablas, fallo };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: consulta } }));
vi.mock("@/services/userManagement/invoke", () => ({
  invokeUserManagement: async () => ({ data: [
    { id: "10000", email: "ocupado@example.com" }, { id: "libre", email: "libre@example.com" },
  ], error: null }),
}));

describe("Directorios completos", () => {
  beforeEach(() => { fallo.pagina = -1; });
  it.each([500, 501, 1001])("TR116-003 · permite administrar y seleccionar las %i empresas", async (n) => {
    tablas.organizations = Array.from({ length: n }, (_, i) => ({
      id: String(i), nombre: "Coinciden", activo: true, logo_url: null, rfc: null, plan: null,
    }));
    expect(await fetchAdminOrganizations()).toHaveLength(n);
    expect(await fetchOrganizationsList()).toHaveLength(n);
    expect((await listActiveOrganizations()).at(-1)?.id).toBe(String(n - 1));
  });

  it("TR116-005 · excluye al usuario con la membresía 10001 y conserva al disponible", async () => {
    tablas.organization_members = Array.from({ length: 10001 }, (_, i) => ({ user_id: String(i) }));
    expect(await fetchAvailableUsersSinMembresia()).toEqual([{ id: "libre", email: "libre@example.com" }]);
  });

  it("TR116-005 · no ofrece una selección incompleta si falla una página de membresías", async () => {
    tablas.organization_members = Array.from({ length: 1001 }, (_, i) => ({ user_id: String(i) }));
    fallo.pagina = 1000;
    await expect(fetchAvailableUsersSinMembresia()).rejects.toThrow(/Fallo en página/);
  });
});
