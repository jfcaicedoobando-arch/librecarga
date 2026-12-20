/** @vitest-environment jsdom */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const registrarPagoLiquidacion = vi.fn();
const cancelarLiquidacion = vi.fn();

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("@/features/comisiones/services", () => ({
  fetchLiquidaciones: vi.fn().mockResolvedValue([]),
  generarLiquidacion: vi.fn().mockResolvedValue("l1"),
  registrarPagoLiquidacion: (...a: unknown[]) => registrarPagoLiquidacion(...a),
  cancelarLiquidacion: (...a: unknown[]) => cancelarLiquidacion(...a),
}));

import { useRegistrarPagoLiquidacion, useCancelarLiquidacion } from "../useLiquidaciones";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("useLiquidaciones double-submit guards (FIN-M12)", () => {
  it("bloquea doble envío síncrono en pago y cancelación de liquidación", async () => {
    let resolvePago!: () => void;
    let resolveCancel!: () => void;
    registrarPagoLiquidacion.mockImplementation(() => new Promise<void>((r) => { resolvePago = r; }));
    cancelarLiquidacion.mockImplementation(() => new Promise<void>((r) => { resolveCancel = r; }));

    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(
      () => ({ pago: useRegistrarPagoLiquidacion(), cancel: useCancelarLiquidacion() }),
      { wrapper: wrapper(qc) },
    );

    const p1 = result.current.pago.mutateAsync({ id: "l1", fecha_pago: "2026-01-01", metodo_pago: "03", referencia: "R1" });
    await expect(
      result.current.pago.mutateAsync({ id: "l1", fecha_pago: "2026-01-01", metodo_pago: "03", referencia: "R1" }),
    ).rejects.toThrow(/en curso/);
    expect(registrarPagoLiquidacion).toHaveBeenCalledTimes(1);
    await act(async () => { resolvePago(); await p1; });

    const c1 = result.current.cancel.mutateAsync({ id: "l1", motivo: "error" });
    await expect(
      result.current.cancel.mutateAsync({ id: "l1", motivo: "error" }),
    ).rejects.toThrow(/en curso/);
    expect(cancelarLiquidacion).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveCancel();
      await expect(c1).resolves.toBeUndefined();
    });
    await waitFor(() => expect(registrarPagoLiquidacion).toHaveBeenCalledTimes(1));
    qc.clear();
  });
});
