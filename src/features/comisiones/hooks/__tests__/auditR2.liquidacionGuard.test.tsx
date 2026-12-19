import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  generarLiquidacion: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/features/comisiones/services", () => ({
  fetchLiquidaciones: vi.fn(),
  generarLiquidacion: mocks.generarLiquidacion,
  registrarPagoLiquidacion: vi.fn(),
  cancelarLiquidacion: vi.fn(),
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: mocks.notifySuccess,
  notifyError: mocks.notifyError,
}));

import { useGenerarLiquidacion } from "../useLiquidaciones";

function makeWrapper(qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("auditR2 · useGenerarLiquidacion guardas", () => {
  it("reutiliza el mismo request_id en reintento y lo renueva tras éxito", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useGenerarLiquidacion(), { wrapper: makeWrapper(qc) });
    const params = { vendedora_id: "v-1", periodo: "2026-10", organization_id: "org-1" };

    mocks.generarLiquidacion.mockRejectedValueOnce(new Error("timeout"));
    await act(async () => { await result.current.mutateAsync(params).catch(() => undefined); });
    const idIntento1 = mocks.generarLiquidacion.mock.calls[0][0].request_id;

    mocks.generarLiquidacion.mockResolvedValueOnce("liq-1");
    await act(async () => { await result.current.mutateAsync(params); });
    const idIntento2 = mocks.generarLiquidacion.mock.calls[1][0].request_id;
    expect(idIntento2).toBe(idIntento1);

    mocks.generarLiquidacion.mockResolvedValueOnce("liq-2");
    await act(async () => { await result.current.mutateAsync(params); });
    const idIntento3 = mocks.generarLiquidacion.mock.calls[2][0].request_id;
    expect(idIntento3).not.toBe(idIntento1);
    qc.clear();
  });

  it("bloquea una segunda llamada síncrona mientras la primera está en vuelo", async () => {
    let resolver!: (v: string) => void;
    mocks.generarLiquidacion.mockReturnValue(new Promise<string>((r) => { resolver = r; }));
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const { result } = renderHook(() => useGenerarLiquidacion(), { wrapper: makeWrapper(qc) });
    const params = { vendedora_id: "v-1", periodo: "2026-10", organization_id: "org-1" };

    await act(async () => {
      const p1 = result.current.mutateAsync(params);
      await expect(result.current.mutateAsync(params)).rejects.toThrow("Ya hay una liquidación generándose.");
      resolver("liq-1");
      await expect(p1).resolves.toBe("liq-1");
    });
    expect(mocks.generarLiquidacion).toHaveBeenCalledTimes(1);
    qc.clear();
  });
});
