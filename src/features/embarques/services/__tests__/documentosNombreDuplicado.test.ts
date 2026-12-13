/** Sentry JAVASCRIPT-REACT-86: nombre de documento repetido es regla de negocio. */
import { describe, it, expect, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/services/storage/index", () => ({ uploadFile: vi.fn(), deleteFile: vi.fn() }));
vi.mock("@/services/bitacora/registrar", () => ({ registrarActividad: vi.fn() }));

import { createDocumentoEmbarqueRow } from "@/features/embarques/services/documentos";

describe("createDocumentoEmbarqueRow", () => {
  it.each([true, false])("verifica la respuesta perdida sin repetir el alta, confirmada=%s", async (confirmada) => {
    mock.resetResults();
    const id = crypto.randomUUID();
    const uuid = vi.spyOn(crypto, "randomUUID").mockReturnValueOnce(id);
    mock.setTableResultOnce("documentos_embarque", { data: null, error: { code: "", message: "TypeError: Failed to fetch" } });
    mock.setTableResultOnce("documentos_embarque", { data: confirmada ? { id } : null, error: null });
    try {
      const envio = createDocumentoEmbarqueRow({ embarqueId: "e1", nombre: "BL" });
      if (confirmada) await expect(envio).resolves.toBeUndefined();
      else await expect(envio).rejects.toThrow("actualiza la lista");
      expect(mock.tableCalls.map(c => c.ops)).toEqual([["insert"], ["select", "eq", "eq", "is"]]);
      expect(mock.tableCalls[0].opArgs[0][0]).toMatchObject({ id, embarque_id: "e1" });
      expect(mock.tableCalls[1].opArgs).toEqual([["id"], ["embarque_id", "e1"], ["id", id], ["deleted_at", null]]);
    } finally {
      uuid.mockRestore();
    }
  });

  it("nombre repetido da mensaje en español y no se manda a Sentry", async () => {
    mock.setTableResult("documentos_embarque", {
      data: null,
      error: { code: "23505", message: 'duplicate key value violates unique constraint "documentos_embarque_unico_por_nombre"' },
    });
    const err = await createDocumentoEmbarqueRow({ embarqueId: "e1", nombre: "BL Master" }).catch((e) => e);
    expect(err.name).toBe("ReglaNegocioError");
    expect(err.expected).toBe(true);
    expect(err.message).toContain("«BL Master»");
  });
  it("otros errores se propagan igual", async () => {
    mock.setTableResult("documentos_embarque", { data: null, error: { code: "42501", message: "rls" } });
    const err = await createDocumentoEmbarqueRow({ embarqueId: "e1", nombre: "X" }).catch((e) => e);
    expect(err.name).not.toBe("ReglaNegocioError");
  });
});
