import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
const fetchNombresUsuarios = vi.hoisted(() => vi.fn());

vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/features/admin/services/usuario/availableUsers", () => ({ fetchNombresUsuarios }));

import { fetchMiembrosAsignables } from "../miembrosAsignables";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
  fetchNombresUsuarios.mockReset().mockResolvedValue([{ id: "u1", full_name: "Ana Operadora" }]);
});

describe("RBAC-M2 fetchMiembrosAsignables", () => {
  it("corta sin organizationId", async () => {
    expect(await fetchMiembrosAsignables(null)).toEqual([]);
    expect(mock.tableCalls).toHaveLength(0);
  });

  it("propaga error de organization_members en lugar de devolver []", async () => {
    mock.setTableResult("organization_members", { data: null, error: { message: "rls denied" } });
    await expect(fetchMiembrosAsignables("org-1")).rejects.toThrow();
  });

  it("filtra roles elegibles y resuelve nombres", async () => {
    mock.setTableResult("organization_members", {
      data: [
        { user_id: "u1", role: "operador" },
        { user_id: "u2", role: "viewer" },
      ],
      error: null,
    });
    const out = await fetchMiembrosAsignables("org-1");
    expect(out).toEqual([{ id: "u1", email: "Ana Operadora", role: "operador" }]);
  });
});
