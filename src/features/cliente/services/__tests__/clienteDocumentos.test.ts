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

const auditoria = vi.hoisted(() => ({ registrarActividad: vi.fn(), logClientError: vi.fn() }));
vi.mock("@/services/bitacora/registrar", () => auditoria);
vi.mock("@/services/observability/logClientError", () => auditoria);

import { eliminarDocumentoCliente, subirDocumentoCliente, urlDocumentoCliente } from "../clienteDocumentos";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
  vi.clearAllMocks();
});

const entrada = {
  organizationId: "org-a",
  clienteId: "c1",
  tipo: "Contrato de servicios" as const,
  archivo: new File(["pdf"], "Mi Póliza.pdf", { type: "application/pdf" }),
  fechaDocumento: "2026-10-01",
  notas: "  Firma  ",
};

it("conserva la carpeta, los metadatos del cliente y la vigencia del enlace", async () => {
  mock.setTableResult("cliente_documentos", { data: { id: "d1" }, error: null });
  await expect(subirDocumentoCliente(entrada)).resolves.toEqual({ id: "d1" });
  const path = storage.uploadFile.mock.calls[0][0];
  expect(path).toMatch(/^clientes\/c1\/\d+-Mi-Poliza\.pdf$/);
  expect(storage.uploadFile).toHaveBeenCalledWith(path, entrada.archivo, { contentType: "application/pdf" });
  expect(mock.getMutationPayload("cliente_documentos")).toEqual({
    organization_id: "org-a", cliente_id: "c1", tipo: entrada.tipo, nombre: entrada.archivo.name,
    archivo: path, mime_type: "application/pdf", tamano_bytes: 3, fecha_documento: "2026-10-01",
    fecha_vencimiento: null, notas: "Firma", uploaded_by: "u1",
  });
  await urlDocumentoCliente(path);
  expect(storage.getSignedUrl).toHaveBeenCalledWith(path, 300);
  expect(storage.deleteFile).not.toHaveBeenCalled();
});

it("propaga el error original del alta aunque tampoco se pueda limpiar el archivo", async () => {
  const error = { message: "Sin permiso" };
  mock.setTableResult("cliente_documentos", { data: null, error });
  storage.deleteFile.mockRejectedValueOnce(new Error("Storage"));
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    await expect(subirDocumentoCliente(entrada)).rejects.toBe(error);
    expect(storage.deleteFile).toHaveBeenCalledWith(storage.uploadFile.mock.calls[0][0]);
    expect(warn).toHaveBeenCalledOnce();
  } finally {
    warn.mockRestore();
  }
});

describe("RBAC-H5 eliminarDocumentoCliente", () => {
  it("conserva el borrado confirmado si fallan la limpieza y la bitácora", async () => {
    const doc = { id: "d2", archivo: "clientes/c1/b.pdf" };
    mock.setTableResult("cliente_documentos", { data: { id: doc.id }, error: null });
    storage.deleteFile.mockRejectedValueOnce(new Error("Storage"));
    auditoria.registrarActividad.mockRejectedValueOnce(new Error("Bitácora"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await expect(eliminarDocumentoCliente(doc)).resolves.toBeUndefined();
      expect(mock.getMutationPayload("cliente_documentos", "update")).toEqual({
        deleted_at: expect.any(String), deleted_by: "u1",
      });
      expect(storage.deleteFile).toHaveBeenCalledBefore(auditoria.registrarActividad);
      expect(auditoria.registrarActividad).toHaveBeenCalledWith({
        modulo: "clientes", accion: "eliminar_documento_cliente", entidadId: "d2", entidadNombre: doc.archivo,
      });
      expect(auditoria.logClientError).toHaveBeenCalledOnce();
      expect(warn).toHaveBeenCalledTimes(2);
    } finally {
      warn.mockRestore();
    }
  });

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
    expect(auditoria.registrarActividad).not.toHaveBeenCalled();
  });
});
