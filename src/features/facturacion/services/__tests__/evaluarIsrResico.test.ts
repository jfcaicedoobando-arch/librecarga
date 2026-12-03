import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcMock, fetchAmbienteMock } = vi.hoisted(() => ({
  rpcMock: vi.fn(),
  fetchAmbienteMock: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: rpcMock } }));
vi.mock("../datosFiscalesCliente", () => ({ fetchAmbienteEmision: fetchAmbienteMock }));

import { evaluarIsrResico } from "../evaluarIsrResico";

const baseInput = {
  organizationId: "org-1",
  clienteId: "cli-1",
  cantidad: 2,
  precioUnitario: 500,
  tipoIva: "gravado_16" as const,
};

describe("evaluarIsrResico", () => {
  beforeEach(() => vi.clearAllMocks());

  it("devuelve pendiente sin llamar RPC si el ambiente no es sandbox ni live", async () => {
    fetchAmbienteMock.mockResolvedValueOnce(null);
    await expect(evaluarIsrResico(baseInput)).resolves.toEqual({
      estado: "pendiente",
      motivo: "conexion_pendiente",
      monto_ret_isr: null,
    });
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("invoca evaluar_isr_resico en sandbox/live y valida el resultado", async () => {
    fetchAmbienteMock.mockResolvedValueOnce("live");
    rpcMock.mockResolvedValueOnce({
      data: { estado: "aplica", motivo: "resico_pm", monto_ret_isr: 12.5 },
      error: null,
    });
    await expect(evaluarIsrResico(baseInput)).resolves.toEqual({
      estado: "aplica",
      motivo: "resico_pm",
      monto_ret_isr: 12.5,
    });
    expect(rpcMock).toHaveBeenCalledWith("evaluar_isr_resico", {
      p_org_id: "org-1",
      p_cliente_id: "cli-1",
      p_ambiente: "live",
      p_cantidad: 2,
      p_precio_unitario: 500,
      p_tipo_iva: "gravado_16",
    });
  });

  it("propaga errores de evaluar_isr_resico", async () => {
    fetchAmbienteMock.mockResolvedValueOnce("sandbox");
    rpcMock.mockResolvedValueOnce({ data: null, error: new Error("RPC_FAIL") });
    await expect(evaluarIsrResico(baseInput)).rejects.toThrow("RPC_FAIL");
  });
});
