import { useState } from "react";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import type { MovimientoBBVA } from "@/features/tesoreria/services";
import type { useCuentasBancarias } from "./useTesoreriaCuentas";
import type { VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";

type ConsultaCuentas = ReturnType<typeof useCuentasBancarias>;

export function resolverCuenta(consulta: ConsultaCuentas, solicitada: string) {
  const cuentas = consulta.data ?? [];
  const cuentasOcupadas = consulta.isLoading || consulta.isError;
  const activa = cuentasOcupadas ? undefined : cuentas.find((cuenta) => cuenta.id === solicitada);
  return {
    cuentas,
    cuentasOcupadas,
    cuentaId: activa?.id ?? "",
    moneda: activa?.moneda ?? "MXN",
    alias: activa?.alias,
    mensajeSinCuenta: solicitada ? "Esta cuenta ya no está disponible. Selecciona otra."
      : "Selecciona una cuenta para empezar a conciliar.",
  };
}

/** La selección sólo vale para el resultado y la evidencia con los que se abrió. */
export function useCuentaConciliacion(
  cuentaId: string, movimientos: readonly MovimientoBBVA[], contexto: string, error: boolean,
  vinculos?: ReadonlyMap<string, VinculoPdfMovimiento>,
) {
  const [seleccion, setSeleccion] = useState<{ id: string; version: string } | null>(null);
  const [refPago, setRefPago] = useState<RefPago | null>(null);
  const version = (m: MovimientoBBVA) => JSON.stringify([contexto, m, vinculos?.get(m.id)]);
  const actual = seleccion && !error && movimientos.find(m => m.id === seleccion.id && m.cuenta_bancaria_id === cuentaId);
  const movimientoSeleccionado = actual && seleccion?.version === version(actual) ? actual : null;

  // Quitar también la selección guardada: volver al filtro anterior no debe reabrir el panel.
  if (seleccion && !movimientoSeleccionado) {
    setSeleccion(null);
    setRefPago(null);
  }

  const seleccionarMovimiento = (movimiento: MovimientoBBVA) => {
    if (movimiento.cuenta_bancaria_id !== cuentaId) return;
    if (movimiento.id !== movimientoSeleccionado?.id) setRefPago(null);
    setSeleccion({ id: movimiento.id, version: version(movimiento) });
  };
  const cerrarMovimiento = () => setSeleccion(prev => prev === seleccion ? null : prev);

  const panelKey = movimientoSeleccionado?.id ?? cuentaId;
  return { movimientoSeleccionado, panelKey, seleccionarMovimiento, cerrarMovimiento, refPago, setRefPago };
}
