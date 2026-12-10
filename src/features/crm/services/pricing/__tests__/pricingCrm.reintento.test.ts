import { beforeEach, expect, it, vi } from "vitest";
const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));
vi.mock("@/lib/auth/authOperationScope", () => ({ captureAuthDataScope: () => ({ userId: "u" }) }));
import { crearSolicitud } from "../pricingCrm";
beforeEach(() => { mock.resetResults(); mock.tableCalls.length = 0; });

it("COM-H02 recupera el mismo borrador después del conflicto de alta y conserva correcciones", async () => {
  const datos = { id: "sol", solicitante_id: "u", folio: "", organization_id: "org", oportunidad_id: "op", origen: "Monterrey" };
  mock.setTableResultOnce("crm_solicitudes_pricing", { data: null, error: { code: "23505", message: "duplicado" } });
  mock.setTableResultOnce("crm_solicitudes_pricing", { data: { ...datos, estado: "borrador" }, error: null });
  await expect(crearSolicitud(datos)).resolves.toMatchObject({ id: "sol", origen: "Monterrey" });
  const [alta, recuperacion] = mock.tableCalls;
  expect(alta.ops).toContain("insert");
  expect(recuperacion.ops).toContain("update");
  expect(recuperacion.opArgs).toEqual(expect.arrayContaining([["id", "sol"], ["created_by", "u"], ["organization_id", "org"], ["oportunidad_id", "op"], ["estado", "borrador"]]));
});
