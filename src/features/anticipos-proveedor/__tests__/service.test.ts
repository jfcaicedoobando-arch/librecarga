import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  registrarAnticipo,
  aplicarAnticipo,
  cancelarAnticipo,
  fetchAplicadoEnEmbarque,
} from "../services/anticiposProveedorService";
import { supabase } from "@/integrations/supabase/client";

const fromMock = vi.hoisted(() => {
  const is = vi.fn();
  const chain: Record<string, unknown> = {};
  chain.select = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.is = is.mockImplementation(() => chain);
  chain.order = vi.fn(() => chain);
  chain.range = vi.fn(async () => ({
    data: [{ anticipo_id: "a-1", monto_aplicado: 50, proveedor_facturas: { embarque_id: "e-1" } }],
    error: null,
  }));
  return { from: vi.fn(() => chain), is };
});

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(),
    from: fromMock.from,
  },
}));

const VALID_UUID = "00000000-0000-0000-0000-000000000000";

describe("AnticiposProveedor Service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registrarAnticipo llama a la RPC correcta", async () => {
    const mockData = { id: VALID_UUID, monto: 100 };
    (supabase.rpc as any).mockResolvedValueOnce({ data: mockData, error: null });

    const result = await registrarAnticipo({
      proveedorId: VALID_UUID,
      monto: 100,
      moneda: "MXN"
    });

    expect(supabase.rpc).toHaveBeenCalledWith("registrar_anticipo_proveedor", expect.any(Object));
    expect(result).toEqual(mockData);
  });

  it("aplicarAnticipo valida monto positivo", async () => {
    await expect(aplicarAnticipo(VALID_UUID, VALID_UUID, -10)).rejects.toThrow(/monto/i);
  });

  it("cancelarAnticipo requiere motivo mínimo", async () => {
    await expect(cancelarAnticipo(VALID_UUID, "no")).rejects.toThrow(/motivo/i);
  });

  it("fetchAplicadoEnEmbarque filtra facturas de proveedor eliminadas", async () => {
    const out = await fetchAplicadoEnEmbarque("e-1");
    expect(out).toEqual({ "a-1": 50 });
    expect(fromMock.is).toHaveBeenCalledWith("proveedor_facturas.deleted_at", null);
    expect(fromMock.is).toHaveBeenCalledWith("deleted_at", null);
  });
});
