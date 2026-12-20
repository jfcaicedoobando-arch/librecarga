import { beforeEach, describe, expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchClientesForSelect } from "../listado";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
});

describe("RBAC-M4 fetchClientesForSelect", () => {
  it("pagina con range y desempate determinista por id", async () => {
    mock.setTableResult("clientes", { data: [{ id: "c1", nombre: "ACME" }], error: null });
    const rows = await fetchClientesForSelect("org-1");
    expect(rows).toEqual([{ id: "c1", nombre: "ACME" }]);
    const call = mock.tableCalls[0];
    expect(call.opArgs).toContainEqual(["organization_id", "org-1"]);
    expect(call.opArgs).toContainEqual(["deleted_at", null]);
    expect(call.ops).toContain("range");
    const orders = call.opArgs.filter((_, i) => call.ops[i] === "order");
    expect(orders).toEqual([["nombre"], ["id"]]);
  });
});
