import { TimbradoRecuperacionError } from "../services/timbradoRecuperacion";
import { useRef } from "react";
import { TimbradoContratoError } from "../services/timbradoWire";
import type { TimbradoScope } from "./useTimbradoScope";
import { descripcionTimbradoExitoso } from "../utils/usoCfdiTimbrado";
import { CancelacionContratoError } from "../services/cancelacionErrorWire";
import { useMutation, useQueryClient, type QueryClient } from "@tanstack/react-query";

import { emitirFacturapi, cancelarFacturapi, FacturapiError, type MotivoCancelacionSat, type CancelarFacturapiResult } from "@/features/facturacion/services/facturapi";
import { esPendiente } from "@/features/facturacion/services/timbradoPendiente";
import { facturas as facturasKeys } from "@/features/facturacion/queryKeys";
import { notifySuccess, notifyError, notifyInfo, notifyWarning } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import { invalidateHuecoFacturacion } from "@/features/facturacion/hooks/invalidateHuecoFacturacion";
import { invalidarTrasTimbrado } from "@/features/facturacion/hooks/invalidarTrasTimbrado";
import { getErrorMessage } from "@/lib/errors";

class TimbradoEnCursoError extends Error {
  constructor() { super("Ya hay un timbrado en curso para esta factura."); }
}

/**
 * Timbrado: feedback e invalidaciones se acotan a la confirmación original.
 * El resultado fiscal en vuelo no se cancela ni se convierte en un fallo local.
 */
export function useTimbrarFactura() {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    retry: false,
    mutationKey: queryKeys.facturacion.emitirFactura,
    mutationFn: async (vars: string | { facturaId: string; facturaNumero?: string; scope: TimbradoScope }) => {
      if (inFlightRef.current) throw new TimbradoEnCursoError();
      if (typeof vars !== "string") vars.scope.authScope.assertCurrent();
      inFlightRef.current = true;
      try {
        return await emitirFacturapi(typeof vars === "string" ? vars : vars.facturaId);
      } finally {
        inFlightRef.current = false;
      }
    },
    onError: (error, vars) => {
      if (error instanceof TimbradoEnCursoError) return;
      if (typeof vars !== "string" && !vars.scope.isAuthCurrent()) return;
      if (error instanceof TimbradoContratoError || error instanceof TimbradoRecuperacionError) {
        const facturaId = typeof vars === "string" ? vars : vars.facturaId;
        invalidarTrasTimbrado(qc, facturaId);
        notifyWarning(undefined, {
          title: `Timbrado sin confirmar · ${typeof vars === "string" ? vars : vars.facturaNumero ?? facturaId}`,
          description: error.message, error, context: { facturaId },
          method: "FACTURACION_TIMBRADO_RESULTADO_INCIERTO", duration: 15000,
        });
        return;
      }
      if (typeof vars !== "string" && !vars.scope.authScope.isCurrent()) return;
      notifyError(undefined, { title: "No se pudo timbrar", description: getErrorMessage(error),
        error, method: "FEATURES_FACTURACION_HOOKS_USETIMBRARFACTURA_1" });
    },
    onSuccess: (res, vars) => {
      // El resultado fiscal debe reconciliarse aunque se haya cerrado el diálogo.
      // Nunca invalidar cachés de otra sesión; nunca continuar la confirmación vieja.
      if (typeof vars !== "string" && !vars.scope.isAuthCurrent()) return;
      qc.invalidateQueries({ queryKey: facturasKeys.all });
      invalidateHuecoFacturacion(qc);
      invalidarTrasTimbrado(qc, typeof vars === "string" ? vars : vars.facturaId);
      const dialogCurrent = typeof vars === "string" || vars.scope.authScope.isCurrent();
      if (esPendiente(res)) {
        // 202: no hay UUID ni folio y la factura sigue "Por timbrar". Decir
        // "timbrada" haría creer que ya facturó e invitaría a duplicar el CFDI.
        notifyInfo(undefined, {
          title: dialogCurrent ? "Timbrado en proceso"
            : `Timbrado en proceso · ${typeof vars === "string" ? vars : vars.facturaNumero ?? vars.facturaId}`,
          description: dialogCurrent ? res.message
            : `${res.message} No vuelvas a timbrar esta factura; consulta su estado.`,
          duration: 15000,
        });
      } else if (dialogCurrent) {
        notifySuccess(undefined, {
          title: "Factura timbrada correctamente",
          description: descripcionTimbradoExitoso(res),
        });
      }
    },
  });
}

type CancelarVars = {
  facturaId: string;
  motivo: MotivoCancelacionSat;
  sustituyeUuid?: string;
  sustituidaPorFacturaId?: string;
};

class CancelacionEnCursoError extends Error {
  constructor() { super("Ya hay una cancelación en curso para esta factura."); }
}

function notificarCancelacionIncierta(err: Error, qc: QueryClient, facturaId: string): boolean {
  if (!(err instanceof CancelacionContratoError)) return false;
  invalidarTrasTimbrado(qc, facturaId);
  notifyWarning(undefined, {
    title: "Cancelación sin confirmar",
    description: err.message,
    error: err,
    context: { facturaId },
    method: "CANCELACION_RESULTADO_INCIERTO",
  });
  return true;
}

/** Manejo compartido de `cancelarFacturapi` (flujo normal y reintento SAT, v13.821.6). */
function manejarResultadoCancelacion(res: CancelarFacturapiResult, qc: QueryClient, facturaId: string): void {
  if (res.uncertain) {
    notifyInfo(undefined, {
      title: "Cancelación enviada · verificando",
      description:
        (res.message
          ?? "La solicitud fue enviada, pero FacturApi tardó en confirmar. Estamos verificando el estado; no vuelvas a cancelarla.")
        + " Usa “Verificar estatus” en el detalle de la factura para consultar el resultado.",
      duration: 15000,
    });
  } else if (res.pending) {
    notifyInfo(undefined, {
      title: "Cancelación enviada al SAT",
      description: res.message
        ?? "El receptor tiene hasta 72 h para aceptar. El sistema reconciliará automáticamente.",
      duration: 12000,
    });
  } else {
    notifySuccess(undefined, { title: res.sustituida ? "CFDI sustituido" : "CFDI cancelado" });
  }
  qc.invalidateQueries({ queryKey: facturasKeys.all });
  invalidateHuecoFacturacion(qc);
  invalidarTrasTimbrado(qc, facturaId);
}

/** Cancelación con 3 ramas de éxito y reintento ámbar ante error transitorio del SAT. */
export function useCancelarFactura() {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationKey: queryKeys.facturacion.cancelarFactura,
    mutationFn: async (vars: CancelarVars) => {
      if (inFlightRef.current) throw new CancelacionEnCursoError();
      inFlightRef.current = true;
      try {
        return await cancelarFacturapi(vars.facturaId, vars.motivo, vars.sustituyeUuid, vars.sustituidaPorFacturaId);
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: (res, vars) => manejarResultadoCancelacion(res, qc, vars.facturaId),
    onError: (err: Error, vars) => {
      if (err instanceof CancelacionEnCursoError) return;
      if (notificarCancelacionIncierta(err, qc, vars.facturaId)) return;
      if (err instanceof FacturapiError && err.transient) {
        notifyWarning(undefined, {
          title: "Servicio SAT no disponible",
          description: getErrorMessage(err),
          duration: 15000,
          method: "FEATURES_FACTURACION_HOOKS_USETIMBRARFACTURA_TRANSIENT",
          error: err, context: { facturaId: vars.facturaId },
          action: {
            label: "Reintentar",
            onClick: () => {
              if (inFlightRef.current) return;
              inFlightRef.current = true;
              cancelarFacturapi(vars.facturaId, vars.motivo, vars.sustituyeUuid, vars.sustituidaPorFacturaId)
                .then((res) => manejarResultadoCancelacion(res, qc, vars.facturaId))
                .catch((e: Error) => {
                  if (notificarCancelacionIncierta(e, qc, vars.facturaId)) return;
                  notifyError(undefined, { title: "No se pudo cancelar la factura", description: getErrorMessage(e), error: e, method: "FEATURES_FACTURACION_HOOKS_USETIMBRARFACTURA_RETRY" });
                })
                .finally(() => { inFlightRef.current = false; });
            },
          },
        });
        return;
      }
      notifyError(undefined, { title: "No se pudo cancelar la factura", description: getErrorMessage(err), error: err, method: "FEATURES_FACTURACION_HOOKS_USETIMBRARFACTURA_2" });
    },
  });
}
