/** @vitest-environment jsdom */
import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("@/lib/ui/appFeedback", () => ({
  notifySuccess: vi.fn(),
  notifyError: vi.fn(),
}));
vi.mock("@/lib/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: "u1" } }),
}));
vi.mock("@/hooks/shared", () => ({
  useOrgFilter: () => ({ organizationId: "org-1", orgListo: true }),
}));
vi.mock("@/features/tesoreria/services", () => ({
  listarCuentas: vi.fn().mockResolvedValue([]),
  crearCuenta: vi.fn().mockResolvedValue({ id: "c1" }),
  actualizarCuenta: vi.fn().mockResolvedValue({ id: "c1" }),
  eliminarCuenta: vi.fn().mockResolvedValue(undefined),
  fetchSaldosCuentas: vi.fn().mockResolvedValue([]),
  cuentaTieneMovimientos: vi.fn().mockResolvedValue(false),
}));

import { useCrearCuenta, useActualizarCuenta, useEliminarCuenta } from "../useTesoreriaCuentas";
import { tesoreria } from "../../queryKeys";

function wrapper(qc: QueryClient) {
  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
}

beforeEach(() => vi.clearAllMocks());

describe("useTesoreriaCuentas (FIN-M9)", () => {
  it("invalida tesoreria.all al crear, actualizar y eliminar cuentas", async () => {
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(
      () => ({
        crear: useCrearCuenta(),
        actualizar: useActualizarCuenta(),
        eliminar: useEliminarCuenta(),
      }),
      { wrapper: wrapper(qc) },
    );

    result.current.crear.mutate({} as never);
    await waitFor(() => expect(result.current.crear.isSuccess).toBe(true));
    result.current.actualizar.mutate({ id: "c1", patch: {} });
    await waitFor(() => expect(result.current.actualizar.isSuccess).toBe(true));
    result.current.eliminar.mutate("c1");
    await waitFor(() => expect(result.current.eliminar.isSuccess).toBe(true));

    const callsAll = spy.mock.calls.filter(([arg]) => JSON.stringify(arg?.queryKey) === JSON.stringify(tesoreria.all));
    expect(callsAll).toHaveLength(3);
    qc.clear();
  });
});
