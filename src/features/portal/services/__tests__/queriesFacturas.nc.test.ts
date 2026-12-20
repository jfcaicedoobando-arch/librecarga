import { beforeEach, describe, expect, it, vi } from "vitest";
import { createSupabaseMock } from "@/services/__tests__/_supabaseChainMock";

const h = vi.hoisted(() => ({ mock: null as ReturnType<typeof createSupabaseMock> | null }));
vi.mock("@/integrations/supabase/client", () => ({
  get supabase() {
    return h.mock!.supabase;
  },
}));

import { fetchPortalNotasCreditoFactura } from "../queriesFacturas";
import { NC_CLIENTE_ESTADOS_VIGENTES } from "@/lib/domain/estadosFactura";

beforeEach(() => {
  h.mock = createSupabaseMock();
});

describe("fetchPortalNotasCreditoFactura", () => {
  it("filtra notas de crédito vigentes y excluye papelera por factura", async () => {
    const row = { id: "nc-1", folio: "NC-1", monto: 100, estado: "Aplicada" };
    h.mock!.setTableResult("factura_notas_credito", { data: [row], error: null });

    const res = await fetchPortalNotasCreditoFactura("fac-1");
    expect(res).toEqual([row]);
    expect(h.mock!.tableCalls).toEqual([
      expect.objectContaining({
        table: "factura_notas_credito",
        ops: expect.arrayContaining(["select", "eq", "in", "is", "order", "limit"]),
        opArgs: expect.arrayContaining([
          ["factura_id", "fac-1"],
          ["estado", [...NC_CLIENTE_ESTADOS_VIGENTES]],
          ["deleted_at", null],
        ]),
      }),
    ]);
  });
});
