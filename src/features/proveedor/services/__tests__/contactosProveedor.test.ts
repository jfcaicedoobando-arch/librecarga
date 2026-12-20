import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  const m = createSupabaseMock();
  (m.supabase as unknown as Record<string, unknown>).auth = {
    getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
  };
  return m;
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { eliminarContactoProveedor } from "../contactosProveedor";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
});

describe("RBAC-H5 eliminarContactoProveedor", () => {
  it("resuelve cuando el update devuelve la fila eliminada", async () => {
    mock.setTableResult("proveedor_contactos", { data: { id: "c1" }, error: null });
    await expect(eliminarContactoProveedor("c1")).resolves.toBeUndefined();
    expect(mock.tableCalls[0].ops).toContain("select");
  });

  it("lanza cuando el update devuelve 0 filas", async () => {
    mock.setTableResult("proveedor_contactos", { data: null, error: null });
    await expect(eliminarContactoProveedor("c-ajeno")).rejects.toThrow(/No se eliminó el contacto/);
  });
});
