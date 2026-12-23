import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook } from "@testing-library/react";

const saldosState = vi.hoisted(() => ({
  data: [
    { id: "cta-mxn", saldo: 10000 },
    { id: "cta-usd", saldo: 200 },
  ],
}));

vi.mock("@/features/tesoreria", () => ({
  useSaldosCuentas: () => saldosState,
}));

import {
  useCuentaPagoSeleccionada,
  usePrefillMontoPago,
  useSobregiroCuentaPago,
} from "@/features/cxp/hooks/usePagoProveedorForm.cuentas";

const CUENTAS = [
  { id: "cta-mxn", moneda: "MXN" },
  { id: "cta-usd", moneda: "USD" },
];

describe("usePagoProveedorForm.cuentas", () => {
  beforeEach(() => {
    saldosState.data = [
      { id: "cta-mxn", saldo: 10000 },
      { id: "cta-usd", saldo: 200 },
    ];
  });

  it("useCuentaPagoSeleccionada preselecciona la única cuenta de la moneda del pago al abrir", () => {
    const setCuentaId = vi.fn();
    const { result } = renderHook(() =>
      useCuentaPagoSeleccionada({
        cuentas: CUENTAS,
        moneda: "USD",
        open: true,
        cuentaId: "",
        setCuentaId,
        pagoEditarId: null,
        requiereCuenta: true,
      }),
    );

    expect(result.current.cuentasDeMoneda).toEqual([{ id: "cta-usd", moneda: "USD" }]);
    expect(setCuentaId).toHaveBeenCalledWith("cta-usd");
  });

  it("exige elegir si hay dos de la misma divisa o ninguna y conserva la elección al editar", () => {
    const setCuentaId = vi.fn();
    const cuentas = [...CUENTAS, { id: "mxn-otra", moneda: "MXN" }];
    const defaults = { cuentas, moneda: "MXN", open: true, cuentaId: "", setCuentaId, requiereCuenta: true };
    const { rerender } = renderHook(({ cuentaId, moneda, pagoEditarId, cuentaTocada }) =>
      useCuentaPagoSeleccionada({ ...defaults, cuentaId, moneda, cuentaTocada, pagoEditarId: pagoEditarId || null }),
    { initialProps: { cuentaId: "", moneda: "MXN", pagoEditarId: "", cuentaTocada: false } });
    rerender({ cuentaId: "", moneda: "EUR", pagoEditarId: "", cuentaTocada: false });
    rerender({ cuentaId: "mxn-otra", moneda: "MXN", pagoEditarId: "", cuentaTocada: true });
    rerender({ cuentaId: "mxn-otra", moneda: "MXN", pagoEditarId: "pago", cuentaTocada: false });
    expect(setCuentaId).not.toHaveBeenCalled();
    rerender({ cuentaId: "cta-usd", moneda: "MXN", pagoEditarId: "", cuentaTocada: false });
    expect(setCuentaId).toHaveBeenCalledWith("");
  });

  it("useCuentaPagoSeleccionada realinea cuenta al cambiar moneda si no fue tocada manualmente y la respeta si fue tocada", () => {
    const setCuentaId = vi.fn();
    renderHook(() =>
      useCuentaPagoSeleccionada({
        cuentas: CUENTAS,
        moneda: "USD",
        open: true,
        cuentaId: "cta-mxn",
        setCuentaId,
        pagoEditarId: null,
        requiereCuenta: true,
        cuentaTocada: false,
      }),
    );
    expect(setCuentaId).toHaveBeenCalledWith("cta-usd");

    setCuentaId.mockClear();
    renderHook(() =>
      useCuentaPagoSeleccionada({
        cuentas: CUENTAS,
        moneda: "USD",
        open: true,
        cuentaId: "cta-mxn",
        setCuentaId,
        pagoEditarId: null,
        requiereCuenta: true,
        cuentaTocada: true,
      }),
    );
    expect(setCuentaId).not.toHaveBeenCalled();
  });

  it("useCuentaPagoSeleccionada limpia cuentaId en efectivo (requiereCuenta=false) y al cerrar", () => {
    const setCuentaId = vi.fn();
    renderHook(() =>
      useCuentaPagoSeleccionada({
        cuentas: CUENTAS,
        moneda: "MXN",
        open: true,
        cuentaId: "cta-mxn",
        setCuentaId,
        pagoEditarId: null,
        requiereCuenta: false,
      }),
    );
    expect(setCuentaId).toHaveBeenCalledWith("");

    setCuentaId.mockClear();
    renderHook(() =>
      useCuentaPagoSeleccionada({
        cuentas: CUENTAS,
        moneda: "MXN",
        open: false,
        cuentaId: "cta-mxn",
        setCuentaId,
        pagoEditarId: null,
        requiereCuenta: true,
      }),
    );
    expect(setCuentaId).toHaveBeenCalledWith("");
  });

  it("usePrefillMontoPago redondea hacia arriba al centavo para USD pagado en MXN y no sobreescribe si ya fue capturado", () => {
    const setMonto = vi.fn();
    renderHook(() =>
      usePrefillMontoPago({
        open: true,
        facturaId: "fac-1",
        facturaSaldo: 10,
        facturaMoneda: "USD",
        moneda: "MXN",
        esUsdPagadoEnMxn: true,
        tcNum: 17.333,
        pagoEditarId: null,
        montoCapturado: false,
        setMonto,
      }),
    );
    // 10 * 17.333 = 173.33
    expect(setMonto).toHaveBeenCalledWith("173.33");

    setMonto.mockClear();
    renderHook(() =>
      usePrefillMontoPago({
        open: true,
        facturaId: "fac-1",
        facturaSaldo: 100.001,
        facturaMoneda: "MXN",
        moneda: "MXN",
        esUsdPagadoEnMxn: false,
        tcNum: null,
        pagoEditarId: null,
        montoCapturado: false,
        setMonto,
      }),
    );
    expect(setMonto).toHaveBeenCalledWith("100.01");

    setMonto.mockClear();
    renderHook(() =>
      usePrefillMontoPago({
        open: true,
        facturaId: "fac-1",
        facturaSaldo: 100,
        facturaMoneda: "MXN",
        moneda: "MXN",
        esUsdPagadoEnMxn: false,
        tcNum: null,
        pagoEditarId: null,
        montoCapturado: true,
        setMonto,
      }),
    );
    expect(setMonto).not.toHaveBeenCalled();
  });

  it("useSobregiroCuentaPago detecta sobregiro y devuelve null cuando no requiere cuenta", () => {
    const { result } = renderHook(() =>
      useSobregiroCuentaPago({
        requiereCuenta: true,
        cuentaId: "cta-usd",
        cuentaSeleccionada: { id: "cta-usd", moneda: "USD" },
        montoNum: 250,
        monedaPago: "USD",
        tcNum: null,
      }),
    );
    expect(result.current.saldoCuentaSeleccionada).toBe(200);
    expect(result.current.montoEnMonedaCuenta).toBe(250);
    expect(result.current.sobregiro).toBe(true);

    const { result: rEfectivo } = renderHook(() =>
      useSobregiroCuentaPago({
        requiereCuenta: false,
        cuentaId: "",
        cuentaSeleccionada: null,
        montoNum: 50000,
        monedaPago: "MXN",
        tcNum: null,
      }),
    );
    expect(rEfectivo.current.saldoCuentaSeleccionada).toBeNull();
    expect(rEfectivo.current.sobregiro).toBe(false);
  });
});
