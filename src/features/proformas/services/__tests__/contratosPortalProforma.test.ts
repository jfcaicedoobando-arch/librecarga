import { describe, expect, it, vi } from "vitest";
import { fetchBitacoraProforma } from "../bitacoraProforma";
import { responderPortalProforma } from "../portalPublico";

const stub = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: stub }));

function consulta(data: unknown) {
  stub.from.mockReturnValueOnce({
    data, error: null, eq: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    limit: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(),
  });
}

describe("Acuses y bitácora de proformas", () => {
  it("requiere que el acuse de proforma coincida con la decisión", async () => {
    const acuse = { id: "proforma", estado_cliente: "rechazada", respondida_at: "2026-06-01T03:00:00Z" };
    stub.rpc.mockResolvedValueOnce({ data: acuse }).mockResolvedValueOnce({ data: acuse });
    await expect(responderPortalProforma("token", "aceptada")).rejects.toThrow("confirmar");
    expect(await responderPortalProforma("token", "rechazada", "Importe incorrecto")).toEqual(acuse);
  });

  it("acepta detalles históricos nulos y rechaza un arreglo como detalle", async () => {
    consulta([{ detalles: null }, { detalles: { motivo: "Corrección" } }]);
    expect(await fetchBitacoraProforma("p")).toEqual([{ detalles: {} }, { detalles: { motivo: "Corrección" } }]);
    consulta([{ detalles: [] }]);
    await expect(fetchBitacoraProforma("p")).rejects.toThrow();
  });

});
