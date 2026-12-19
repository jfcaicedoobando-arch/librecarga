import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { listarSolicitudesCostoReal } from "../recotizarPricing";

describe("listarSolicitudesCostoReal — paginación determinista", () => {
  beforeEach(() => {
    mock.tableCalls.length = 0;
    mock.resetResults();
  });

  it("desempata por id ascendente después de respondida_at", async () => {
    mock.setTableResult("crm_solicitudes_pricing", { data: [], error: null, count: 0 });
    await listarSolicitudesCostoReal(0, "todos", "todos");
    const call = mock.tableCalls.find((c) => c.table === "crm_solicitudes_pricing");
    const orderArgs = call?.opArgs.filter((_, i) => call.ops[i] === "order") ?? [];
    expect(orderArgs).toEqual([
      ["respondida_at", { ascending: false, nullsFirst: false }],
      ["id", { ascending: true }],
    ]);
  });
});
