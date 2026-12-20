import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { listarTraspasos } from "../traspasos";

beforeEach(() => {
  mock.resetResults();
  mock.tableCalls.length = 0;
});

describe("listarTraspasos (FIN-H5)", () => {
  it("pagina más allá de 1000 filas con desempate por id", async () => {
    const p1 = Array.from({ length: 1000 }, (_, i) => ({ id: `t-${i}` }));
    const p2 = [{ id: "t-1000" }];
    mock.setTableResultOnce("traspasos_bancarios", { data: p1, error: null });
    mock.setTableResultOnce("traspasos_bancarios", { data: p2, error: null });
    const rows = await listarTraspasos();
    expect(rows).toHaveLength(1001);
    const calls = mock.tableCalls.filter((c) => c.table === "traspasos_bancarios");
    expect(calls).toHaveLength(2);
    expect(calls[0]?.ops).toContain("range");
    expect(calls[0]?.opArgs).toContainEqual(["id", { ascending: true }]);
    expect(calls[0]?.opArgs).toContainEqual(["deleted_at", null]);
  });

  it("listarTraspasos propaga errores de lectura", async () => {
    mock.setTableResultOnce("traspasos_bancarios", { data: null, error: new Error("tr fail") });
    await expect(listarTraspasos()).rejects.toThrow("tr fail");
  });
});
