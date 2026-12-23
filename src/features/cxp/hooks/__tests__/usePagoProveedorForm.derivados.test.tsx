import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const saldoProvState = vi.hoisted(() => ({
  data: { saldoTotal: 5000, facturasPendientes: 2, moneda: "MXN" } as {
    saldoTotal: number;
    facturasPendientes: number;
    moneda: string;
  } | null,
  isLoading: false,
}));

const validarPagoMock = vi.hoisted(() => vi.fn());
const calcularImpactoMock = vi.hoisted(() => vi.fn());

vi.mock("@/features/cxp/hooks/useSaldoProveedorCxp", () => ({
  useSaldoProveedorCxp: () => saldoProvState,
}));

vi.mock("@/features/cxp/services/pagoProveedorValidaciones", () => ({
  validarPagoProveedor: (...args: unknown[]) => validarPagoMock(...args),
}));

vi.mock("@/features/cxp/services/pagoImpactoPreview", () => ({
  calcularImpactoPago: (...args: unknown[]) => calcularImpactoMock(...args),
}));

import { usePagoProveedorDerivados, type DerivadosArgs } from "@/features/cxp/hooks/usePagoProveedorForm.derivados";
import type { FacturaCxP } from "@/features/cxp/services";
import type { CuentaBancaria } from "@/features/tesoreria";

function makeFactura(overrides: Partial<FacturaCxP> = {}): FacturaCxP {
  return {
    id: "fac-1",
    proveedor_id: "prov-1",
    moneda: "MXN",
    saldo: 1000,
    pagado: 200,
    total: 1200,
    subtotal: 1034.48,
    iva: 165.52,
    ieps: 0,
    retenciones: 0,
    fecha_emision: "2026-10-01",
    estado_aprobacion: "aprobada",
    ...overrides,
  } as FacturaCxP;
}

function makeArgs(overrides: Partial<DerivadosArgs> = {}): DerivadosArgs {
  return {
    factura: makeFactura(),
    open: true,
    hoy: "2026-10-15",
    fecha: "2026-10-15",
    monto: "500",
    montoNum: 500,
    montoEnMonedaFactura: 500,
    moneda: "MXN",
    tcNum: null,
    bloqueadoPorTc: false,
    requiereCuenta: true,
    cuenta: { id: "cta-1", banco: "BBVA", alias: "Operativa", numero_cuenta: "010203048765", moneda: "MXN" } as CuentaBancaria,
    diffMxn: "",
    esUsdPagadoEnMxn: false,
    modo: "crear",
    montoOriginalEnMonedaFactura: 0,
    ...overrides,
  };
}

describe("usePagoProveedorDerivados", () => {
  beforeEach(() => {
    saldoProvState.data = { saldoTotal: 5000, facturasPendientes: 2, moneda: "MXN" };
    saldoProvState.isLoading = false;
    validarPagoMock.mockReset().mockReturnValue({ valido: true, errores: [], avisos: [] });
    calcularImpactoMock.mockReset().mockReturnValue({ saldoRestante: 500 });
  });

  it("usePagoProveedorDerivados retorna impacto null cuando no hay factura seleccionada", () => {
    const { result } = renderHook(() => usePagoProveedorDerivados(makeArgs({ factura: null })));

    expect(result.current.impacto).toBeNull();
    expect(calcularImpactoMock).not.toHaveBeenCalled();
    expect(validarPagoMock).toHaveBeenCalledWith(expect.objectContaining({ factura: null }));
  });

  it("usePagoProveedorDerivados calcula impacto en modo crear con etiqueta de cuenta y saldo de proveedor", () => {
    const { result } = renderHook(() => usePagoProveedorDerivados(makeArgs()));

    expect(result.current.validacion).toEqual({ valido: true, errores: [], avisos: [] });
    expect(result.current.impacto).toEqual({ saldoRestante: 500 });
    expect(calcularImpactoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        factura: { moneda: "MXN", saldo: 1000, pagado: 200, total: 1200 },
        cuentaEtiqueta: "Operativa — BBVA · •8765 (MXN)",
        proveedor: expect.objectContaining({ saldoTotal: 5000 }),
      }),
    );
  });

  it("usePagoProveedorDerivados suma el monto original al saldo base del proveedor y la factura en modo editar", () => {
    saldoProvState.isLoading = true;
    const { result } = renderHook(() =>
      usePagoProveedorDerivados(
        makeArgs({
          modo: "editar",
          montoOriginalEnMonedaFactura: 200,
          cuenta: { id: "cta-2", banco: "Santander", alias: null, moneda: "MXN" } as unknown as CuentaBancaria,
        }),
      ),
    );

    expect(result.current.cargandoSaldoProveedor).toBe(true);
    expect(calcularImpactoMock).toHaveBeenCalledWith(
      expect.objectContaining({
        factura: { moneda: "MXN", saldo: 1200, pagado: 0, total: 1200 },
        cuentaEtiqueta: "Santander (MXN)",
        proveedor: expect.objectContaining({ saldoTotal: 5200 }),
      }),
    );
  });
});
