import { expect, it, vi } from "vitest";
import { fetchDemoLeads } from "../demoLeads";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

it("recupera los 501 contactos, con orden estable en fechas iguales", async () => {
  mock.setTableResultOnce("demo_leads", { data: Array.from({ length: 500 }, (_, id) => ({ id })), error: null });
  mock.setTableResultOnce("demo_leads", { data: [{ id: 500 }], error: null });
  const rows = await fetchDemoLeads();
  expect(rows).toHaveLength(501);
  expect(mock.tableCalls[1].opArgs).toContainEqual(["id"]);
  expect(mock.tableCalls[1].opArgs).toContainEqual([500, 999]);
});
