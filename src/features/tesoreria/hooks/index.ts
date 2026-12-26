/**
 * Barrel puro del feature `tesoreria/hooks`.
 * No contiene implementación (Auditoría Paso 2).
 */
import { useVinculosPdfPorMovimiento as consultarVinculosPdf } from "./useVinculosPdfPorMovimiento";

export {
  useCuentasBancarias,
  useCrearCuenta,
  useActualizarCuenta,
  useEliminarCuenta,
  useSaldosCuentas,
  useTieneMovimientosCuenta,
} from "./useTesoreriaCuentas";
export {
  useMovimientos,
  useConciliacionResumen,
  useImportarMovimientos,
  useSugerirCandidatos,
  useConciliarPago,
  useDesconciliar,
  useIgnorarMovimiento,
  useRegistrarMovimientoManual,
  useEliminarMovimientoManual,
} from "./useTesoreriaMovimientos";
export { useResumenTesoreria } from "./useResumenTesoreria";
export { useFlujoProyectado } from "./useFlujoProyectado";
;
export * from "./useMovimientosPendientes";
export { usePagosProgramables } from "./usePagosProgramables";
export type { VinculoPdfMovimiento } from "./useVinculosPdfPorMovimiento";
export const useVinculosPdfPorMovimiento = consultarVinculosPdf;
