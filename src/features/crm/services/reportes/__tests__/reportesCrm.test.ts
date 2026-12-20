import { describe, it, expect, vi, beforeEach } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { listTableros, listReportes } from "../reportesCrm";

beforeEach(() => {
  mock.tableCalls.length = 0;
  mock.resetResults();
});

describe("reportesCrm tenant scoping (C-2)", () => {
  it("listTableros filtra por organization_id y corta si está vacío", async () => {
    expect(await listTableros("")).toEqual([]);
    expect(mock.tableCalls).toHaveLength(0);

    mock.setTableResult("crm_tableros", { data: [{ id: "t1", organization_id: "org-1" }], error: null });
    const rows = await listTableros("org-1");
    expect(rows).toHaveLength(1);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["organization_id", "org-1"]);
    expect(mock.tableCalls[0].opArgs).toContainEqual(["deleted_at", null]);
  });

  it("listReportes aplica organization_id cuando se proporciona", async () => {
    mock.setTableResult("crm_reportes", { data: [], error: null });
    await listReportes("tab-1", "org-1");
    const call = mock.tableCalls[0];
    expect(call.opArgs).toContainEqual(["tablero_id", "tab-1"]);
    expect(call.opArgs).toContainEqual(["organization_id", "org-1"]);
    expect(call.opArgs).toContainEqual(["deleted_at", null]);
  });
});
