import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NuqsTestingAdapter } from "nuqs/adapters/testing";
import { describe, expect, it, vi } from "vitest";
import { useComprasPagosController } from "../useComprasPagosController";

vi.mock("@/hooks/shared/useOrgFilter", () => ({
  useOrgFilter: () => ({ organizationId: "org-1", orgListo: true }),
}));
vi.mock("@/features/compras/services/pagosGlobal", () => ({
  listarPagosProveedorGlobal: vi.fn(async () => [40, 10, 5].map((monto, i) => ({ monto, moneda: "MXN", es_anticipo_aplicado: i > 0, metodo_pago: "Transferencia" }))),
}));

function makeWrapper(searchParams = "") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => (
    <NuqsTestingAdapter searchParams={searchParams}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </NuqsTestingAdapter>
  );
}

describe("useComprasPagosController · Limpiar fecha", () => {
  it("al limpiar desde/hasta no rebota al primer día del mes ni a hoy", () => {
    const { result } = renderHook(() => useComprasPagosController(), {
      wrapper: makeWrapper(),
    });
    expect(result.current.desde).not.toBe("");
    expect(result.current.hasta).not.toBe("");

    act(() => {
      result.current.setDesde("");
      result.current.setHasta("");
    });

    expect(result.current.desde).toBe("");
    expect(result.current.hasta).toBe("");
  });
});

it("excluye los anticipos aplicados del egreso del mes y separa su filtro", async () => {
  const { result } = renderHook(() => useComprasPagosController(), { wrapper: makeWrapper() });
  await waitFor(() => expect(result.current.totalMxn).toBe(40));
  expect(result.current.metodosDisponibles).toEqual(["Aplicación de anticipo", "Transferencia"]);
});
