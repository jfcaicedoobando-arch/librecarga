/** @vitest-environment jsdom */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const invalidateProfit = vi.fn();
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("@/lib/query/invalidateSeguroFacturaDependencies", () => ({
  invalidateSeguroFacturaDependencies: vi.fn(),
}));
vi.mock("@/features/profit/hooks/invalidateProfitDependencies", () => ({
  invalidateProfitDependencies: (...args: unknown[]) => invalidateProfit(...args),
}));
vi.mock("../../domain/intentoPagoLote", () => ({
  conIntentoPagoLote: (input: unknown, enviar: (d: unknown) => Promise<string>) => enviar(input),
}));
vi.mock("@/features/cxp/services/pagoProveedorLote", () => ({
  registrarPagoProveedorLote: vi.fn().mockResolvedValue("lote-1"),
}));
vi.mock("@/features/cxp/services/cerrarFacturaSinPago", () => ({
  cerrarFacturaProveedorSinPago: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/features/cxp/services/proveedorNotasCredito", () => ({
  crearNotaCreditoProveedor: vi.fn().mockResolvedValue("nc-1"),
  aplicarNotaCredito: vi.fn().mockResolvedValue(undefined),
  aprobarNotaCredito: vi.fn().mockResolvedValue(undefined),
  cancelarNotaCredito: vi.fn().mockResolvedValue(undefined),
  fetchNotasCreditoFactura: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/features/cxp/services", () => ({
  subirArchivosNcProveedor: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@/hooks/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/shared")>();
  return actual;
});

import { usePagoProveedorLote } from "../usePagoProveedorLote";
import { useCerrarFacturaProveedorSinPago } from "../useCerrarFacturaSinPago";
import { useAplicarNotaCredito } from "../useNotasCreditoProveedor";
import { queryKeys } from "@/lib/query";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("CxP invalidaciones Round-3 (FIN-M9)", () => {
  it("usePagoProveedorLote invalida proveedorFacturas.all y profit dependencies", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => usePagoProveedorLote(), { wrapper: wrapper(qc) });

    result.current.mutate({ renglones: [{ facturaId: "f1", monto: 100 }] } as never);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.proveedorFacturas.all });
    expect(invalidateProfit).toHaveBeenCalledWith(qc);
    qc.clear();
  });

  it("useCerrarFacturaProveedorSinPago invalida tesoreria.all", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useCerrarFacturaProveedorSinPago(), { wrapper: wrapper(qc) });

    result.current.mutate({ facturaId: "f1", motivo: "compensacion" });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.tesoreria.all });
    qc.clear();
  });

  it("useAplicarNotaCredito invalida tesoreria.all", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useAplicarNotaCredito("f1"), { wrapper: wrapper(qc) });

    result.current.mutate("nc-1");
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(spy).toHaveBeenCalledWith({ queryKey: queryKeys.tesoreria.all });
    qc.clear();
  });
});
