import { entornoIntentoCobro } from "./entornoIntentoCobro";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import React from "react";

vi.mock("@/features/facturacion/services/pagos", () => ({
  listarPagosFactura: vi.fn(),
  registrarPagoFactura: vi.fn(),
  eliminarPagoFactura: vi.fn(),
}));
vi.mock("@/lib/query", () => ({
  queryKeys: {
    facturas: {
      all: ["facturas"],
      pagos: (id: string) => ["facturas", "pagos", id],
    },
    facturacion: { bandejaPrefix: () => ["facturacion", "bandeja"] },
    dashboardEjecutivo: { all: ["dashboard-ejecutivo"] },
    direccion: { all: ["direccion"] },
    presupuesto: { all: ["presupuesto"] },
    profit: { all: ["profit"] },
    cxc: { all: ["cxc"] },
    tesoreria: { all: ["tesoreria"] },
    comisiones: { all: ["comisiones"] },
    bandejas: { carteraPendiente: ["bandeja", "cartera-pendiente"] },
  },
}));

import {
  listarPagosFactura,
  registrarPagoFactura,
  eliminarPagoFactura,
} from "@/features/facturacion/services/pagos";
import { usePagosFactura, useRegistrarPagoFactura, useEliminarPagoFactura } from "../usePagosFactura";

const pagoPrueba = { factura_id: "fac-1", monto: 200, moneda: "MXN" as const, fecha_pago: "2026-12-10",
  forma_pago: "03", tipo_cambio: 1, monto_aplicado_factura: 200 };
const mockListar = vi.mocked(listarPagosFactura);
const mockRegistrar = vi.mocked(registrarPagoFactura);
const mockEliminar = vi.mocked(eliminarPagoFactura);

function makeWrapper(qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })) {
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  }
  return Wrapper;
}

// v13.309.24 (Anexo A): mockReset restaura implementaciones default, no sólo calls.
// Previene flakes bajo paralelismo pesado donde un mock resuelto en un test
// contamina al siguiente si sólo se llamó clearAllMocks.
beforeEach(() => {
  entornoIntentoCobro();
  mockListar.mockReset();
  mockRegistrar.mockReset();
  mockEliminar.mockReset();
});

describe("usePagosFactura", () => {
  it("happy path: retorna lista de pagos para un facturaId", async () => {
    mockListar.mockResolvedValue([{ id: "p1", monto: 500 }] as never);
    const { result } = renderHook(() => usePagosFactura("fac-1"), { wrapper: makeWrapper() });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.data).toHaveLength(1);
  });

  it("no hace fetch cuando facturaId es undefined", () => {
    const { result } = renderHook(() => usePagosFactura(undefined), { wrapper: makeWrapper() });
    expect(result.current.fetchStatus).toBe("idle");
    expect(mockListar).not.toHaveBeenCalled();
  });
});

describe("useRegistrarPagoFactura", () => {
  it("happy path: llama registrarPagoFactura e invalida queries", async () => {
    mockRegistrar.mockResolvedValue({ pagoId: "p2" } as never);
    const { result } = renderHook(() => useRegistrarPagoFactura("fac-1"), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.mutateAsync(pagoPrueba);
    });
    expect(mockRegistrar).toHaveBeenCalledWith({ ...pagoPrueba, client_request_id: expect.any(String) });
  });

  it("error path: mutation queda en error cuando el servicio falla", async () => {
    mockRegistrar.mockRejectedValue(new Error("DB error"));
    const { result } = renderHook(() => useRegistrarPagoFactura("fac-1"), { wrapper: makeWrapper() });
    await act(async () => {
      result.current.mutate(pagoPrueba);
    });
    await waitFor(() => expect(result.current.isError).toBe(true), { timeout: 3000 });
  });
});

describe("useEliminarPagoFactura", () => {
  it("happy path: llama eliminarPagoFactura con el id correcto", async () => {
    mockEliminar.mockResolvedValue(undefined as never);
    const { result } = renderHook(() => useEliminarPagoFactura(), { wrapper: makeWrapper() });
    await act(async () => {
      await result.current.mutateAsync({ id: "p1", facturaId: "fac-1" });
    });
    expect(mockEliminar).toHaveBeenCalledWith("p1");
  });
});


describe("Audit141: overdue count follows payment mutations", () => {
  it.each(["registrar", "eliminar"] as const)("%s invalidates the cached organization count", async (operation) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    const key = ["facturacion", "bandeja", "conteos", "org-A"];
    const banco = ["saldos-cuentas", "movimientos", "conciliacion-resumen"].map(k => ["tesoreria", k, "a"]);
    banco.forEach(k => qc.setQueryData(k, { previo: true }));
    qc.setQueryData(key, { vencidas: 5 });
    const cartera = ["estado-cuenta", ["c1"], null, null, "MXN", true];
    qc.setQueryData(cartera, []);
    qc.setQueryData([...cartera, "kpis"], { adeudado_mxn: 100 });
    qc.setQueryData(["comisiones", "devengadas"], []);
    mockRegistrar.mockResolvedValue({ pagoId: "p1" } as never);
    mockEliminar.mockResolvedValue(undefined as never);
    const { result } = renderHook(() => ({ registrar: useRegistrarPagoFactura("fac-1"), eliminar: useEliminarPagoFactura() }), { wrapper: makeWrapper(qc) });
    await act(async () => {
      if (operation === "registrar") await result.current.registrar.mutateAsync(pagoPrueba);
      else await result.current.eliminar.mutateAsync({ id: "p1", facturaId: "fac-1" });
    });
    for (const k of banco) expect(qc.getQueryState(k)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true);
    expect(qc.getQueryState(cartera)?.isInvalidated).toBe(true);
    expect(qc.getQueryState([...cartera, "kpis"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["comisiones", "devengadas"])?.isInvalidated).toBe(true);
    qc.clear();
  });
});
