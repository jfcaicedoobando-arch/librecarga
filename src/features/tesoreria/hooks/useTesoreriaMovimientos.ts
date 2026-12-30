/**
 * Hooks de movimientos bancarios e conciliación.
 * Extraído de `index.ts` (Auditoría Paso 2: purga de barrels).
 */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { useAuth } from "@/lib/contexts/AuthContext";
import {
  listarMovimientos, importarMovimientos, conciliarConPago, desconciliarMovimiento,
  ignorarMovimiento, sugerirCandidatosDetalle, registrarMovimientoManual,
  eliminarMovimientoManual,
  type FiltrosMovimientos, type MovimientoBBVA, type MovimientoManualPayload,
} from "@/features/tesoreria/services";
import type { MovimientoParseado } from "@/features/tesoreria/domain/import/bbva";
import type { FilaRevisionImportacion } from "@/features/tesoreria/domain/import/revisionImportacion";
import { useMutationWithFeedback } from "@/hooks/shared";
import { notifySuccess } from "@/lib/ui/appFeedback";

import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { consultaTesoreria } from "../queryKeys";
import { contarAuxiliar, correspondeAuxiliar, type NaturalezaAuxiliar } from "../domain/alcanceConciliacion";

function consultaMovimientos(filtros: FiltrosMovimientos | null) {
  // Una única lectura paginada por cuenta, fechas y sesión. Los dos observadores
  // comparten esa misma instantánea aunque cambien el estado y el sentido.
  const rango = filtros && { ...filtros, estado: "todos" as const };
  const key = queryKeys.tesoreria.movimientos(rango?.cuenta_bancaria_id ?? null, rango);
  return {
    queryKey: consultaTesoreria(key, captureAuthDataScope()),
    queryFn: () => listarMovimientos(rango!),
    enabled: !!rango?.cuenta_bancaria_id,
    staleTime: 30_000,
  };
}

export function useMovimientos(filtros: FiltrosMovimientos | null, sentido: NaturalezaAuxiliar = "ambos") {
  return useQuery({
    ...consultaMovimientos(filtros),
    select: filas => filas.filter(m => correspondeAuxiliar(m, filtros?.estado ?? "todos", sentido)),
  });
}

export function useConciliacionResumen(filtros: FiltrosMovimientos | null) {
  return useQuery({ ...consultaMovimientos(filtros), select: contarAuxiliar });
}

export function useImportarMovimientos() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutationWithFeedback({
    mutationFn: ({ cuentaId, movimientos, revision }: { cuentaId: string; movimientos: MovimientoParseado[]; revision?: FilaRevisionImportacion[] }) =>
      importarMovimientos(cuentaId, movimientos, user?.id ?? null, revision),
    invalidate: queryKeys.tesoreria.all,
    // MNY: `silent` — el aviso (éxito y error, con el detalle de guardados y
    // faltantes) lo da `useImportarEstadoCuenta`. Antes salían dos toasts
    // iguales por el mismo fallo de importación.
    silent: true,
    // MNY: una importación puede fallar a medias y dejar filas guardadas; hay
    // que refrescar la pantalla para que el usuario vea lo que sí entró.
    onError: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
    },
  });
}


/**
 * MNY-P2.6 — la ruta manual conserva `truncado`: el panel debe poder avisar
 * que la búsqueda quedó recortada en vez de dar la lista por completa.
 */
export function useSugerirCandidatos(mov: MovimientoBBVA | null) {
  return useQuery({
    queryKey: queryKeys.tesoreria.candidatos(mov?.id ?? null),
    queryFn: () => sugerirCandidatosDetalle(mov!),
    enabled: !!mov,
    staleTime: 30_000,
  });
}

export function useConciliarPago() {
  return useMutationWithFeedback({
    mutationFn: (v: { movId: string; tipo: "cxc" | "cxp"; pagoId: string }) =>
      conciliarConPago(v.movId, v.tipo, v.pagoId),
    invalidate: queryKeys.tesoreria.all,
    successTitle: "Movimiento conciliado",
    errorTitle: "Error al conciliar",
    errorMethod: "CONCILIAR_PAGO",
  });
}

export function useDesconciliar(reactivar = false) {
  return useMutationWithFeedback({
    mutationFn: (movId: string) => desconciliarMovimiento(movId, reactivar),
    invalidate: queryKeys.tesoreria.all,
    successTitle: reactivar ? "Movimiento reactivado" : "Movimiento desconciliado",
    successDescription: reactivar ? "El apunte volvió a Pendiente sin cambiar el saldo." :
      "Se retiró el vínculo bancario. El pago y sus aplicaciones a facturas se conservaron.",
    errorTitle: reactivar ? "Revisa el estado y los vínculos antes de reactivar" : "Error al desconciliar",
    errorMethod: "DESCONCILIAR",
  });
}

export function useIgnorarMovimiento() {
  return useMutationWithFeedback({
    mutationFn: ({ movId, motivo }: { movId: string; motivo: string }) =>
      ignorarMovimiento(movId, motivo),
    invalidate: queryKeys.tesoreria.all,
    successTitle: "Movimiento ignorado",
    errorTitle: "Error al ignorar movimiento",
    errorMethod: "IGNORAR_MOVIMIENTO",
  });
}

/** Q-15.7: alta manual de movimiento bancario (fuera del importador). */
export function useRegistrarMovimientoManual() {
  const { user } = useAuth();
  return useMutationWithFeedback({
    mutationFn: (v: Omit<MovimientoManualPayload, "userId">) =>
      registrarMovimientoManual({ ...v, userId: user?.id ?? null }),
    invalidate: queryKeys.tesoreria.all,
    onSuccess: (resultado) => {
      notifySuccess(undefined, resultado === "recuperado"
        ? { title: "Movimiento recuperado", description: "Se conservó la referencia del registro original." }
        : { title: "Movimiento registrado" });
    },
    errorTitle: "Error al registrar movimiento",
    errorMethod: "REGISTRAR_MOVIMIENTO_MANUAL",
  });
}

/** v13.444.0 — Borrado de movimiento manual (soft-delete). */
export function useEliminarMovimientoManual() {
  return useMutationWithFeedback({
    mutationFn: (movId: string) => eliminarMovimientoManual(movId),
    invalidate: queryKeys.tesoreria.all,
    successTitle: "Movimiento eliminado",
    errorTitle: "Error al eliminar movimiento",
    errorMethod: "ELIMINAR_MOVIMIENTO_MANUAL",
  });
}
