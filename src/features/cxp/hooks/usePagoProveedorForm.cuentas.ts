/**
 * Selección de cuenta bancaria y prefill del monto para el pago a proveedor.
 * Extraído v13.450.2 para mantener `usePagoProveedorForm` bajo el límite de complejidad.
 */
import { useEffect, useMemo } from "react";
import { useSaldosCuentas } from "@/features/tesoreria";
import { calcularMontoEnMonedaCuenta, esSobregiroCuenta } from "./usePagoProveedorForm.saldoInput";

interface CuentaLike {
  id: string;
  moneda: string;
}

/** Cuentas de la moneda del pago + preselección automática al abrir. */
export function useCuentaPagoSeleccionada<T extends CuentaLike>(args: {
  cuentas: T[];
  moneda: string;
  open: boolean;
  cuentaId: string;
  setCuentaId: (id: string) => void;
  pagoEditarId: string | null;
  /**
   * MNY: `false` cuando el método es Efectivo. Sin esta bandera se
   * auto-seleccionaba una cuenta y la RPC derivaba una salida bancaria por un
   * pago hecho en efectivo (bajaba el saldo del banco indebidamente).
   */
  requiereCuenta: boolean;
  /** Si el usuario ya eligió una cuenta manualmente, no sobreescribirla al cambiar moneda. */
  cuentaTocada?: boolean;
}) {
  const {
    cuentas, moneda, open, cuentaId, setCuentaId, pagoEditarId, requiereCuenta, cuentaTocada = false,
  } = args;

  const cuentasDeMoneda = useMemo(
    () => cuentas.filter((c) => c.moneda === moneda),
    [cuentas, moneda],
  );

  const cuentaSeleccionada = useMemo(
    () => cuentas.find((c) => c.id === cuentaId) ?? null,
    [cuentas, cuentaId],
  );

  useEffect(() => {
    if (!open || !requiereCuenta || cuentas.length === 0 || pagoEditarId) return;
    if (!cuentaId) {
      setCuentaId((cuentasDeMoneda[0] ?? cuentas[0]).id);
      return;
    }
    // Al abrir (o al cambiar la moneda del pago antes de que el usuario elija
    // cuenta manualmente), realinear a una cuenta activa de la misma moneda.
    if (!cuentaTocada && cuentaSeleccionada && cuentaSeleccionada.moneda !== moneda && cuentasDeMoneda.length > 0) {
      setCuentaId(cuentasDeMoneda[0].id);
    }
  }, [
    open, cuentaId, cuentas, cuentasDeMoneda, cuentaSeleccionada, moneda,
    pagoEditarId, setCuentaId, requiereCuenta, cuentaTocada,
  ]);

  // Efectivo: se limpia la cuenta para que el pago se envíe sin cuenta bancaria.
  useEffect(() => {
    if (!requiereCuenta && cuentaId) setCuentaId("");
  }, [requiereCuenta, cuentaId, setCuentaId]);

  useEffect(() => {
    if (!open) setCuentaId("");
  }, [open, setCuentaId]);

  return { cuentasDeMoneda, cuentaSeleccionada };
}


/**
 * Prefill del monto: al saldar en MXN una factura extranjera usa el TC;
 * si la moneda del pago coincide con la de la factura, usa el saldo tal cual.
 * Sólo sugiere el saldo mientras el usuario no haya capturado un monto.
 * Cambiar TC, moneda o saldo no debe convertir un pago parcial en uno total.
 */
export function usePrefillMontoPago(args: {
  open: boolean;
  facturaId: string | undefined;
  facturaSaldo: number | undefined;
  facturaMoneda: string | undefined;
  moneda: string;
  esUsdPagadoEnMxn: boolean;
  tcNum: number | null;
  pagoEditarId: string | null;
  montoCapturado: boolean;
  setMonto: (v: string) => void;
}) {
  const {
    open, facturaId, facturaSaldo, facturaMoneda, moneda,
    esUsdPagadoEnMxn, tcNum, pagoEditarId, montoCapturado, setMonto,
  } = args;

  useEffect(() => {
    if (!open || facturaId == null || facturaSaldo == null || pagoEditarId || montoCapturado) return;
    if (esUsdPagadoEnMxn && tcNum) {
      // EC-12: redondeo hacia ARRIBA al centavo. `toFixed` (al más cercano)
      // podía dejar un residuo de ≤ $0.01 en la moneda de la factura que
      // después ya no se podía pagar → factura eternamente abierta. El
      // exceso (< 1 centavo MXN / TC) cabe en la tolerancia del guard de BD
      // (+0.005) y la factura queda saldada.
      setMonto((Math.ceil((facturaSaldo * tcNum - 1e-9) * 100) / 100).toFixed(2));
    } else if (!esUsdPagadoEnMxn && moneda === facturaMoneda) {
      setMonto((Math.ceil((facturaSaldo - 1e-9) * 100) / 100).toFixed(2));
    }
  }, [
    esUsdPagadoEnMxn, moneda, facturaId, facturaSaldo, facturaMoneda, tcNum, open,
    pagoEditarId, montoCapturado, setMonto,
  ]);
}

/** Saldo de la cuenta bancaria seleccionada, monto convertido y bandera de sobregiro. */
export function useSobregiroCuentaPago(args: {
  requiereCuenta: boolean;
  cuentaId: string;
  cuentaSeleccionada: CuentaLike | null;
  montoNum: number;
  monedaPago: string;
  tcNum: number | null;
}) {
  const { requiereCuenta, cuentaId, cuentaSeleccionada, montoNum, monedaPago, tcNum } = args;
  const consultaSaldosCuentas = useSaldosCuentas();

  const saldoCuentaSeleccionada = useMemo(() => {
    if (!requiereCuenta || !cuentaId) return null;
    const match = (consultaSaldosCuentas.data ?? []).find((c) => c.id === cuentaId);
    return match ? match.saldo : null;
  }, [requiereCuenta, cuentaId, consultaSaldosCuentas.data]);

  const montoEnMonedaCuenta = useMemo(
    () =>
      calcularMontoEnMonedaCuenta({
        requiereCuenta,
        monedaCuenta: cuentaSeleccionada?.moneda,
        montoNum,
        monedaPago,
        tcNum,
      }),
    [requiereCuenta, cuentaSeleccionada?.moneda, montoNum, monedaPago, tcNum],
  );

  const sobregiro = esSobregiroCuenta({
    requiereCuenta,
    tieneCuenta: Boolean(cuentaSeleccionada),
    saldoCuenta: saldoCuentaSeleccionada,
    montoEnMonedaCuenta,
  });

  return { saldoCuentaSeleccionada, montoEnMonedaCuenta, sobregiro };
}
