import { expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { usePagoDetalle } from "../usePagoDetalle";

const h = vi.hoisted(() => ({ empresa: "a", leer: vi.fn() }));
vi.mock("@/lib/auth/authOperationScope", () => ({
  captureAuthDataScope: () => ({ organizationId: h.empresa, userId: "usuario", generation: 1 }),
}));
vi.mock("../../services/pagoDetalle", () => ({ fetchPagoDetalle: h.leer }));

it("al cambiar la empresa activa no se muestra el pago almacenado de la anterior", async () => {
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  h.leer.mockResolvedValueOnce({ tipo: "lote_cobro", pago: { id: "lote" } }).mockRejectedValueOnce(new Error("sin permiso"));
  const { result, rerender } = renderHook(() => usePagoDetalle({ tipo: "lote_cobro", id: "lote" }), {
    wrapper: ({ children }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>,
  });
  await waitFor(() => expect(result.current.data?.pago.id).toBe("lote"));
  h.empresa = "b";
  rerender();
  expect(result.current.data).toBeUndefined();
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(h.leer).toHaveBeenCalledTimes(2);
});
