import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { buscarFacturasPorUuidsFiscales } from "../uuidsCapturados";

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
});

function makeUuid(n: number) {
  return `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
}

describe("buscarFacturasPorUuidsFiscales (FIN-H5)", () => {
  it("fragmenta .in en lotes <= 200 y prefiere filas no-Cancelada", async () => {
    const u1 = makeUuid(1);
    const uuids = Array.from({ length: 205 }, (_, i) => makeUuid(i + 1));
    mock.setTableResultOnce("proveedor_facturas", {
      data: [
        { id: "pf-cancel", folio_interno: "CXP-1", estado: "Cancelada", uuid_fiscal: u1 },
        { id: "pf-viva", folio_interno: "CXP-2", estado: "Aprobada", uuid_fiscal: u1.toUpperCase() },
      ],
      error: null,
    });
    mock.setTableResultOnce("proveedor_facturas", { data: [], error: null });

    const mapa = await buscarFacturasPorUuidsFiscales(uuids);
    expect(mock.tableCalls).toHaveLength(2);
    expect(mapa.get(u1.toUpperCase())).toEqual({
      id: "pf-viva",
      folio_interno: "CXP-2",
      estado: "Aprobada",
    });
  });

  it("propaga el error de lectura en vez de devolver mapa vacío", async () => {
    mock.setTableResultOnce("proveedor_facturas", { data: null, error: new Error("uuid fail") });
    await expect(buscarFacturasPorUuidsFiscales([makeUuid(9)])).rejects.toThrow("uuid fail");
  });
});
