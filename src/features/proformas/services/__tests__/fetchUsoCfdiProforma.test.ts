import { expect, it, vi } from "vitest";

const mock = await vi.hoisted(async () => {
  const { createSupabaseMock } = await import("@/services/__tests__/_supabaseChainMock");
  return createSupabaseMock();
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: mock.supabase }));

import { fetchUsoCfdiProforma } from "../convertirAFactura";

it("rechaza G03 con régimen 616 y permite continuar tras corregir la ficha del cliente", async () => {
  mock.setTableResult("proformas", { data: { cliente_id: "c-1" }, error: null });
  const receptor = { rfc: "XAXX010101000", regimen_fiscal: "616" };
  mock.setTableResult("clientes", { data: { ...receptor, uso_cfdi_default: "G03" }, error: null });
  await expect(fetchUsoCfdiProforma("p-1", "org-1")).rejects.toMatchObject({ code: "USO_CFDI_INCOMPATIBLE" });
  mock.setTableResult("clientes", { data: { ...receptor, uso_cfdi_default: "S01" }, error: null });
  await expect(fetchUsoCfdiProforma("p-1", "org-1")).resolves.toBe("S01");
});
