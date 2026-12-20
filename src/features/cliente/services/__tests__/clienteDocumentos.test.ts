import { describe, it, expect, vi, beforeEach } from "vitest";

const storage = vi.hoisted(() => ({
  uploadFile: vi.fn(),
  getSignedUrl: vi.fn(),
  deleteFile: vi.fn(async () => undefined),
}));
vi.mock("@/services/storage", () => storage);

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  const m = createSupabaseMock();
  (m.supabase as unknown as Record<string, unknown>).auth = {
    getUser: async () => ({ data: { user: { id: "u1" } }, error: null }),
  };
  return m;
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { eliminarDocumentoCliente } from "../clienteDocumentos";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
  storage.deleteFile.mockClear();
});

describe("RBAC-H5 eliminarDocumentoCliente", () => {
  it("marca borrado lógico y borra blob cuando afecta una fila", async () => {
    mock.setTableResult("cliente_documentos", { data: { id: "d1" }, error: null });
    await eliminarDocumentoCliente({ id: "d1", archivo: "clientes/c1/a.pdf" });
    expect(mock.tableCalls[0].ops).toContain("select");
    expect(storage.deleteFile).toHaveBeenCalledWith("clientes/c1/a.pdf");
  });

  it("lanza y NO borra blob si RLS/ausencia deja 0 filas afectadas", async () => {
    mock.setTableResult("cliente_documentos", { data: null, error: null });
    await expect(
      eliminarDocumentoCliente({ id: "d-ajeno", archivo: "clientes/c1/a.pdf" }),
    ).rejects.toThrow(/No se eliminó el documento/);
    expect(storage.deleteFile).not.toHaveBeenCalled();
  });
});
