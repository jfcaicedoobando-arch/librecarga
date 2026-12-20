import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchProformaPorId, fetchProformasPendientes } from "../queries";

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
});

describe("proformas queries (FIN-H5)", () => {
  it("fetchProformaPorId filtra embarque_contenedores soft-deleted", async () => {
    mock.setTableResult("proformas", {
      data: {
        id: "11111111-1111-4111-8111-111111111111",
        numero: "PRO-1",
        envios: [],
        facturas_asociadas: [],
      },
      error: null,
    });
    await fetchProformaPorId("11111111-1111-4111-8111-111111111111");
    expect(mock.tableCalls[0]?.opArgs).toContainEqual(["embarque_full.contenedores.deleted_at", null]);
  });

  it("fetchProformasPendientes pagina con orden por id y filtra contenedores soft-deleted", async () => {
    const p1 = Array.from({ length: 1000 }, (_, i) => ({ id: `p-${i}`, conceptos_venta: [] }));
    const p2 = [{ id: "p-1000", conceptos_venta: [] }];
    mock.setTableResultOnce("proformas", { data: p1, error: null });
    mock.setTableResultOnce("proformas", { data: p2, error: null });
    const rows = await fetchProformasPendientes("org-1");
    expect(rows).toHaveLength(1001);
    const calls = mock.tableCalls.filter((c) => c.table === "proformas");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.ops).toContain("range");
    expect(calls[0]?.opArgs).toContainEqual(["id", { ascending: true }]);
    expect(calls[0]?.opArgs).toContainEqual(["conceptos_venta.embarque_contenedores.deleted_at", null]);
  });
});
