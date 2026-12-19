/**
 * Tests de `useCerrarFacturaProveedorSinPago` (Ola A · A4).
 * Verifica que llama al servicio con el payload correcto, invalida las
 * queries relevantes en éxito y expone el error al onError.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { queryKeys } from "@/lib/query";
import { createWrapper } from "@/test/utils/queryWrapper";

const cerrarSvc = vi.fn();
const notifySuccess = vi.fn();
const notifyError = vi.fn();

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: (...a: unknown[]) => notifySuccess(...a),
  notifyError: (...a: unknown[]) => notifyError(...a),
}));
vi.mock("@/features/cxp/services/cerrarFacturaSinPago", () => ({
  cerrarFacturaProveedorSinPago: (...a: unknown[]) => cerrarSvc(...a),
}));

import { useCerrarFacturaProveedorSinPago } from "../useCerrarFacturaSinPago";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("useCerrarFacturaProveedorSinPago", () => {
  it("llama al servicio con el payload, notifica éxito e invalida proveedores y profit", async () => {
    cerrarSvc.mockResolvedValueOnce("ajuste-1");
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    qc.setQueryData(queryKeys.proveedores.all, []);
    qc.setQueryData(queryKeys.profit.all, []);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useCerrarFacturaProveedorSinPago(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        facturaId: "f-1",
        motivo: "compensacion",
        comentario: "NC-9",
      });
    });

    expect(cerrarSvc).toHaveBeenCalledWith({
      facturaId: "f-1",
      motivo: "compensacion",
      comentario: "NC-9",
    });
    expect(qc.getQueryState(queryKeys.proveedores.all)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(queryKeys.profit.all)?.isInvalidated).toBe(true);
    expect(notifySuccess).toHaveBeenCalled();
    expect(notifyError).not.toHaveBeenCalled();
    qc.clear();
  });

  it("dispara notifyError cuando el servicio falla", async () => {
    cerrarSvc.mockRejectedValueOnce(new Error("no se pudo"));
    const { result } = renderHook(() => useCerrarFacturaProveedorSinPago(), {
      wrapper: createWrapper(),
    });

    await act(async () => {
      await result.current
        .mutateAsync({ facturaId: "f-2", motivo: "duplicada" })
        .catch(() => undefined);
    });

    await waitFor(() => expect(notifyError).toHaveBeenCalled());
    expect(notifySuccess).not.toHaveBeenCalled();
  });
});
