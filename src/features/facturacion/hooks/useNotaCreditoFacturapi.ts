import { useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { notifySuccess, notifyError, notifyInfo, notifyWarning } from "@/lib/ui/appFeedback";
import {
  timbrarNotaCreditoFacturapi,
  cancelarNotaCreditoFacturapi,
} from "@/features/facturacion/services/notasCreditoFacturapi";
import { esPendiente } from "@/features/facturacion/services/timbradoPendiente";
import { TimbradoContratoError } from "@/features/facturacion/services/timbradoWire";
import type { MotivoCancelacionSat } from "@/features/facturacion/services/facturapi";
import { facturas as facturasKeys } from "@/features/facturacion/queryKeys";
import { queryKeys } from "@/lib/query";
import { tituloTimbrado } from "@/features/facturacion/utils/uuidCorto";
import { getErrorMessage } from "@/lib/errors";
import { invalidarTrasTimbrado } from "@/features/facturacion/hooks/invalidarTrasTimbrado";

class NcOperacionEnCursoError extends Error {
  constructor(message: string) { super(message); }
}

export function useTimbrarNotaCredito(facturaId: string) {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationKey: queryKeys.facturacion.emitirNotaCredito,
    mutationFn: async (notaCreditoId: string) => {
      if (inFlightRef.current) throw new NcOperacionEnCursoError("Ya hay un timbrado de nota de crédito en curso.");
      inFlightRef.current = true;
      try {
        return await timbrarNotaCreditoFacturapi(notaCreditoId);
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: (res) => {
      if (esPendiente(res)) {
        notifyInfo(undefined, {
          title: "Timbrado en proceso",
          description: res.message,
          duration: 15000,
        });
      } else {
        notifySuccess(undefined, { title: tituloTimbrado("Nota de crédito timbrada", res.uuid) });
      }
    },
    // Una respuesta incierta o un error tras persistir también exige relectura.
    // Esperar el P&L activo no transforma un fallo fiscal en éxito ni lo reintenta.
    onSettled: (_data, err) => {
      if (err instanceof NcOperacionEnCursoError) return;
      return Promise.all([
        qc.invalidateQueries({ queryKey: facturasKeys.notasCredito(facturaId) }),
        qc.invalidateQueries({ queryKey: facturasKeys.notasCreditoRecientes() }),
        invalidarTrasTimbrado(qc, facturaId),
      ]);
    },
    onError: (err: Error) => {
      if (err instanceof NcOperacionEnCursoError) return;
      if (err instanceof TimbradoContratoError) {
        notifyWarning(undefined, {
          title: "Timbrado sin confirmar",
          description: err.message,
          error: err,
          context: { facturaId },
          method: "FACTURACION_NC_TIMBRADO_RESULTADO_INCIERTO",
          duration: 15000,
        });
        return;
      }
      notifyError(undefined, {
        title: "No se pudo timbrar la nota de crédito", description: getErrorMessage(err),
        error: err,
        method: "FEATURES_FACTURACION_HOOKS_USENOTACREDITOFACTURAPI_1",
      });
    },
  });
}

export function useCancelarNotaCredito(facturaId: string) {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationKey: queryKeys.facturacion.cancelarNotaCredito,
    mutationFn: async (vars: { notaCreditoId: string; motivo: MotivoCancelacionSat; sustituyeUuid?: string }) => {
      if (inFlightRef.current) throw new NcOperacionEnCursoError("Ya hay una cancelación de nota de crédito en curso.");
      inFlightRef.current = true;
      try {
        return await cancelarNotaCreditoFacturapi(vars.notaCreditoId, vars.motivo, vars.sustituyeUuid);
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: (res) => {
      if (res.uncertain) {
        // v13.821.6 (P1-2) — timeout con `verifying` persistido: éxito
        // informativo, NO se ofrece reintentar (reenviar la cancelación con
        // resultado incierto es inseguro); el cron reconciliar-cancelaciones
        // resuelve el estatus real.
        notifyInfo(undefined, {
          title: "Cancelación de la NC enviada · verificando",
          description: res.message
            ?? "La solicitud fue enviada, pero FacturApi tardó en confirmar. Estamos verificando el estado; no vuelvas a cancelarla.",
          duration: 15000,
        });
      } else {
        // Ola 4 · N4: si el SAT dejó la cancelación pendiente, la NC sigue
        // viva hasta que el receptor acepte (o pasen 72 h).
        notifySuccess(undefined, {
          title: res.pending ? "Cancelación enviada al SAT (pendiente de aceptación del receptor)" : "Nota de crédito cancelada",
        });
      }
    },
    // Una respuesta incierta o un error tras persistir también exige relectura.
    // Esperar el P&L activo no transforma un fallo fiscal en éxito ni lo reintenta.
    onSettled: (_data, err) => {
      if (err instanceof NcOperacionEnCursoError) return;
      return Promise.all([
        qc.invalidateQueries({ queryKey: facturasKeys.notasCredito(facturaId) }),
        qc.invalidateQueries({ queryKey: facturasKeys.notasCreditoRecientes() }),
        invalidarTrasTimbrado(qc, facturaId),
      ]);
    },
    onError: (err: Error) => {
      if (err instanceof NcOperacionEnCursoError) return;
      notifyError(undefined, {
        title: "No se pudo cancelar la nota de crédito", description: getErrorMessage(err),
        error: err,
        method: "FEATURES_FACTURACION_HOOKS_USENOTACREDITOFACTURAPI_2",
      });
    },
  });
}
