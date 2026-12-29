/**
 * FIX-10 (auditoría): valida que el hook rechaza `esFallback: true` y NO
 * auto-guarda un TC falso en la factura, forzando reintento al usuario.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

const mocks = vi.hoisted(() => ({
  fetchExchangeRates: vi.fn(),
  toastSuccess: vi.fn(),
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));

vi.mock("@/features/catalogos/services", () => ({
  fetchExchangeRates: mocks.fetchExchangeRates,
}));
vi.mock("sonner", () => ({
  toast: { success: mocks.toastSuccess, error: vi.fn() },
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifyError: mocks.notifyError,
  notifySuccess: (_t: unknown, opts: { title: string }) => { mocks.notifySuccess(opts); mocks.toastSuccess(opts?.title); },
}));

import { useBanxicoTipoCambio } from "../useBanxicoTipoCambio";

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client: qc }, children);
}

beforeEach(() => {
  mocks.fetchExchangeRates.mockReset();
  mocks.toastSuccess.mockReset();
  mocks.notifySuccess.mockReset();
  mocks.notifyError.mockReset();
});

describe("useBanxicoTipoCambio · FIX-10 fallback guard", () => {
  it("NO invoca onTC ni muestra success cuando la edge marca esFallback: true", async () => {
    mocks.fetchExchangeRates.mockResolvedValue({
      usdMxn: 17.25, eurMxn: 18.5, esFallback: true,
    });
    const onTC = vi.fn();
    const { result } = renderHook(() => useBanxicoTipoCambio("USD", onTC, "2026-09-30"), { wrapper });

    await act(async () => { result.current.mutate(); });
    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());

    expect(onTC).not.toHaveBeenCalled();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    const call = mocks.notifyError.mock.calls[0][1];
    expect(String(call.error?.message ?? "")).toContain("LC_TC_DOF_NO_DISPONIBLE");
  });

  it("rechaza la estimación EUR aunque USD sea oficial", async () => {
    mocks.fetchExchangeRates.mockResolvedValue({ usdMxn: 18, eurMxn: 18.5, esFallback: false, eurEsFallback: true });
    const onTC = vi.fn();
    const { result } = renderHook(() => useBanxicoTipoCambio("EUR", onTC, "2026-09-30"), { wrapper });
    await act(async () => { result.current.mutate(); });
    await waitFor(() => expect(mocks.notifyError).toHaveBeenCalled());
    expect(onTC).not.toHaveBeenCalled();
  });

  it("descarta una consulta pendiente de la fecha anterior", async () => {
    let terminar!: (r: { usdMxn: number }) => void;
    mocks.fetchExchangeRates.mockReturnValue(new Promise((resolver) => { terminar = resolver; }));
    const onTC = vi.fn();
    const { result, rerender } = renderHook((fecha) => useBanxicoTipoCambio("USD", onTC, fecha), {
      wrapper, initialProps: "2026-09-30",
    });
    await act(async () => { result.current.mutate(); });
    rerender("2026-10-01");
    await act(async () => { terminar({ usdMxn: 18 }); });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(onTC).not.toHaveBeenCalled();
    expect(mocks.notifySuccess).not.toHaveBeenCalled();
  });

  it("invoca onTC con el TC real cuando la edge devuelve datos frescos", async () => {
    mocks.fetchExchangeRates.mockResolvedValue({
      usdMxn: 18.42, eurMxn: 19.9, esFallback: false, fechaAplicada: "2026-09-29",
    });
    const onTC = vi.fn();
    const { result } = renderHook(() => useBanxicoTipoCambio("USD", onTC, "2026-09-30"), { wrapper });

    await act(async () => { result.current.mutate(); });
    await waitFor(() => expect(mocks.toastSuccess).toHaveBeenCalled());

    expect(onTC).toHaveBeenCalledWith(18.42);
    expect(mocks.fetchExchangeRates).toHaveBeenCalledWith("2026-09-30");
    expect(mocks.notifySuccess.mock.calls[0][0].description).toContain("Se completó el campo");
    expect(mocks.notifySuccess.mock.calls[0][0].description).toContain("Publicación DOF");
    expect(mocks.notifySuccess.mock.calls[0][0].description).not.toMatch(/guardad/i);
    expect(mocks.notifyError).not.toHaveBeenCalled();
  });
});
