import { revokeAuthOperations } from "@/lib/auth/authOperationScope";
import { describe, it, expect, vi, beforeEach } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

import { convertirProformaAFactura } from "../convertirAFactura";

const baseParams = {
  proformaIds: ["p1"],
  serieId: "s1",
  metodoPago: "PUE" as const,
  formaPago: "03",
  usoCfdi: "G03",
};

describe("convertirProformaAFactura", () => {
  beforeEach(() => rpc.mockReset());

  it("rechaza cuando no hay proformas seleccionadas", async () => {
    await expect(convertirProformaAFactura({ ...baseParams, proformaIds: [] })).rejects.toThrow("Selecciona al menos una proforma");
    expect(rpc).not.toHaveBeenCalled();
  });

  it("llama al RPC con defaults y devuelve arreglo de borradores", async () => {
    rpc.mockResolvedValueOnce({
      data: [{ id: "F-uuid", numero: "F-1", moneda: "MXN" }],
      error: null,
    });
    const res = await convertirProformaAFactura(baseParams);
    expect(res).toEqual([{ facturaId: "F-uuid", facturaNumero: "F-1", moneda: "MXN" }]);
    expect(rpc).toHaveBeenCalledWith("convertir_proformas_a_factura", {
      p_proforma_ids: ["p1"],
      p_serie_id: "s1",
      p_metodo_pago: "PUE",
      p_forma_pago: "03",
      p_uso_cfdi: "G03",
      // v13.331.9: sin plazo explícito se omite para que la RPC herede el del cliente.
      p_dias_credito: undefined,
      p_notas: undefined,
      p_request_id: undefined,
    });
  });

  it("devuelve dos borradores cuando la proforma es bimoneda", async () => {
    rpc.mockResolvedValueOnce({
      data: [
        { id: "F-mxn", numero: "BORRADOR-aaa", moneda: "MXN" },
        { id: "F-usd", numero: "BORRADOR-bbb", moneda: "USD" },
      ],
      error: null,
    });
    const res = await convertirProformaAFactura(baseParams);
    expect(res).toHaveLength(2);
    expect(res.map((r) => r.moneda)).toEqual(["MXN", "USD"]);
  });

  it("pasa notas, diasCredito y requestId cuando se proveen", async () => {
    rpc.mockResolvedValueOnce({
      data: [{ id: "X", numero: "F-2", moneda: "MXN" }],
      error: null,
    });
    await convertirProformaAFactura({ ...baseParams, diasCredito: 15, notas: "nota", requestId: "req-1" });
    expect(rpc).toHaveBeenCalledWith("convertir_proformas_a_factura", expect.objectContaining({
      p_dias_credito: 15,
      p_notas: "nota",
      p_request_id: "req-1",
    }));
  });

  it("no repite la conversión al cambiar la sesión durante el bloqueo", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "55P03" } });
    const request = convertirProformaAFactura({ ...baseParams, requestId: "req-1" });
    revokeAuthOperations();
    await expect(request).rejects.toMatchObject({ name: "AuthOperationChangedError" });
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("recupera un 55P03 transitorio con una sola clave y el mismo payload", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: "55P03" } })
      .mockResolvedValueOnce({ data: [{ id: "F1", numero: "B", moneda: "MXN" }], error: null });
    const result = await convertirProformaAFactura({ ...baseParams, requestId: "req-1" });
    expect(result).toEqual([{ facturaId: "F1", facturaNumero: "B", moneda: "MXN" }]);
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[0][1].p_request_id).toBe("req-1");
    expect(rpc.mock.calls[1]).toEqual(rpc.mock.calls[0]);
  });

  it.each([
    ["55P03", "req-1", 2],
    ["55P03", undefined, 1],
    ["P0002", "req-1", 1],
    ["", "req-1", 1],
  ] as const)("limita la repetición ante código %s con clave %s", async (code, requestId, total) => {
    const error = { code, message: "fallo simulado" };
    rpc.mockResolvedValue({ data: null, error });
    await expect(convertirProformaAFactura({ ...baseParams, requestId })).rejects.toBe(error);
    expect(rpc).toHaveBeenCalledTimes(total);
  });

  it("propaga el error del RPC", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "DB fail" } });
    await expect(convertirProformaAFactura(baseParams)).rejects.toMatchObject({ message: "DB fail" });
  });

  it("lanza cuando el RPC devuelve arreglo vacío", async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null });
    await expect(convertirProformaAFactura(baseParams)).rejects.toThrow("No se pudo generar la factura");
  });
});
