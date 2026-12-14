import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.rpcCalls.length = 0;
});

const invocar = vi.hoisted(() => vi.fn());
vi.mock("@/services/userManagement/invoke", () => ({ invokeUserManagement: invocar }));
vi.mock("@/lib/observability/logger", () => ({ logger: { warn: vi.fn() } }));

import { createUserViaEdgeFunction } from "../mutaciones.alta";
import { fetchAvailableUsers, fetchNombresUsuarios } from "../availableUsers";

describe("lectura segura del directorio", () => {
  it("no intenta crear la cuenta si no pudo verificar duplicados", async () => {
    mock.setTableResult("organization_members", { data: [], error: null });
    invocar.mockReset().mockResolvedValueOnce({ data: { user: { id: "u1" } }, error: null });
    await expect(createUserViaEdgeFunction({
      email: "a@example.com", password: "prueba", role: "viewer", orgId: "o1",
    })).rejects.toThrow(/verificar el directorio/);
    expect(invocar).toHaveBeenCalledTimes(1);
    expect(invocar).toHaveBeenCalledWith({ action: "list" });
  });

  it("no admite usuarios sin correo y el listado de nombres no transmite señales de sesión", async () => {
    invocar.mockResolvedValueOnce({ data: [{ id: "u" }], error: null });
    await expect(fetchAvailableUsers()).rejects.toThrow();
    invocar.mockResolvedValueOnce({ data: [{ id: "u", full_name: "Ana", email: "a@example.com" }], error: null });
    expect(await fetchNombresUsuarios()).toEqual([{ id: "u", full_name: "Ana" }]);
  });
});
