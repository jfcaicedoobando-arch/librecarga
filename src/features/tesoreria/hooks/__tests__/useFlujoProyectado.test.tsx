import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const mocks = vi.hoisted(() => ({
  cobranza: [] as Array<Record<string, unknown>>,
  cxp: [] as Array<Record<string, unknown>>,
  cuentas: [] as Array<{ id: string; alias: string; banco: string; moneda: string; saldo: number }>,
  liquidaciones: [] as Array<Record<string, unknown>>,
}));

vi.mock("@/features/facturacion/hooks", () => ({
  useCobranza: () => ({ data: mocks.cobranza, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/features/cxp/hooks", () => ({
  useFacturasCxP: () => ({ data: mocks.cxp, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("../useTesoreriaCuentas", () => ({
  useSaldosCuentas: () => ({ data: mocks.cuentas, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/features/catalogos/hooks/useExchangeRates", () => ({
  useExchangeRates: () => ({
    data: { usdMxn: 20, eurMxn: 22, esFallback: false, eurEsFallback: false, fechaAplicada: "2026-12-01" },
    isSuccess: true,
    isError: false,
  }),
}));
vi.mock("@/hooks/shared", () => ({
  useOrgFilter: () => ({ organizationId: "org-1", orgListo: true }),
}));
vi.mock("@/hooks/shared/useDiaNegocio", () => ({
  useDiaNegocio: () => "2026-12-02",
}));
vi.mock("@/features/tesoreria/services", () => ({
  fetchLiquidacionesPendientes: vi.fn(async () => mocks.liquidaciones),
}));

import { useFlujoProyectado } from "../useFlujoProyectado";

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe("useFlujoProyectado", () => {
  beforeEach(() => {
    mocks.cobranza = [];
    mocks.cxp = [
      {
        id: "cxp-1",
        folio_proveedor: "FP-57",
        proveedor_nombre: "Prov",
        moneda: "USD",
        saldo: 2450,
        fecha_vencimiento: "2026-12-15",
        tipo_cambio_usd: 20,
      },
    ];
    mocks.cuentas = [
      { id: "c-1", alias: "Operativa", banco: "BBVA", moneda: "MXN", saldo: 160000 },
    ];
  });

  it("recalcula saldo_inicial_mxn y salidas CxP usando el saldo insoluto tras pago parcial sin caché stale", async () => {
    const { result, rerender } = renderHook(() => useFlujoProyectado(90), { wrapper });

    await waitFor(() => expect(result.current.data).toBeDefined());
    expect(result.current.data!.saldo_inicial_mxn).toBe(160000);
    expect(result.current.data!.total_salidas_mxn).toBe(49000); // 2450 * 20

    // Simula pago parcial de USD 450 (MXN 9,000): baja saldo CxP a 2000 y banco a 151,000
    mocks.cxp = [{ ...mocks.cxp[0], saldo: 2000 }];
    mocks.cuentas = [{ ...mocks.cuentas[0], saldo: 151000 }];
    rerender();

    expect(result.current.data!.saldo_inicial_mxn).toBe(151000);
    expect(result.current.data!.total_salidas_mxn).toBe(40000); // 2000 * 20
  });
});
