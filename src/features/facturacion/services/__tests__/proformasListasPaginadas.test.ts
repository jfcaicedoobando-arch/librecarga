import { expect, it, vi } from "vitest";
import { fetchProformasListas } from "../proformasListas";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

it("recupera también la proforma 501 sin truncar la búsqueda ni cambiar el alcance", async () => {
  const lote = Array.from({ length: 500 }, (_, i) => ({ id: String(i) }));
  mock.setTableResultOnce("proformas", { data: lote, error: null });
  mock.setTableResultOnce("proformas", { data: [{ id: "PF1" }], error: null });
  const filas = await fetchProformasListas("org");
  expect(filas).toHaveLength(501);
  expect(filas.at(-1)?.id).toBe("PF1");
  expect(mock.tableCalls[1].opArgs).toContainEqual(["organization_id", "org"]);
  expect(mock.tableCalls[1].opArgs).toContainEqual([500, 999]);
});
