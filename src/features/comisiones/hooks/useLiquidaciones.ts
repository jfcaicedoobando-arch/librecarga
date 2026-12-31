/**
 * Hooks de liquidaciones de comisión: lectura + generación + registro de pago.
 */
import { useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { usePayloadRequestId, scopeDePayload } from "@/lib/idempotency";
import {
  fetchLiquidaciones,
  generarLiquidacion,
  registrarPagoLiquidacion,
  cancelarLiquidacion,
  aprobarLiquidacion,
  type GenerarLiquidacionParams,
  type RegistrarPagoLiquidacionParams,
  type CancelarLiquidacionParams,
} from "@/features/comisiones/services";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

export function useLiquidaciones() {
  return useQuery({
    queryKey: queryKeys.comisiones.liquidaciones(),
    queryFn: fetchLiquidaciones,
    staleTime: 30_000,
  });
}

/** BL-05: la BD ya impide dos liquidaciones del mismo periodo (unique 23505). */
function mensajeGenerarLiquidacion(error: Error): string {
  const raw = getErrorMessage(error);
  if (raw.includes("uq_liquidaciones_comision_org_vendedora_periodo") || raw.includes("23505")) {
    return "Ya existe una liquidación para esa vendedora y periodo; revisa el listado antes de generar otra.";
  }
  return raw;
}

export function useGenerarLiquidacion() {
  const qc = useQueryClient();
  const reqId = usePayloadRequestId();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationFn: async (p: GenerarLiquidacionParams) => {
      if (inFlightRef.current) throw new Error("Ya hay una liquidación generándose.");
      inFlightRef.current = true;
      try {
        const request_id = p.request_id ?? reqId.get(scopeDePayload([p.organization_id, p.vendedora_id, p.periodo]));
        return await generarLiquidacion({ ...p, request_id });
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: () => {
      reqId.reset();
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      notifySuccess(undefined, { title: "Liquidación generada" });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo generar liquidación", description: mensajeGenerarLiquidacion(error), error, method: "GENERATE_LIQUIDACION" });
    },
  });
}

class LiquidacionEnCursoError extends Error {
  constructor(message: string) { super(message); }
}

export function useRegistrarPagoLiquidacion() {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationFn: async (p: RegistrarPagoLiquidacionParams) => {
      if (inFlightRef.current) throw new LiquidacionEnCursoError("Ya hay un pago de liquidación en curso.");
      inFlightRef.current = true;
      try {
        return await registrarPagoLiquidacion(p);
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      qc.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
      notifySuccess(undefined, { title: "Pago de liquidación registrado" });
    },
    onError: (error: Error) => {
      if (error instanceof LiquidacionEnCursoError) return;
      notifyError(undefined, { title: "No se pudo registrar pago", description: getErrorMessage(error), error, method: "REGISTER_LIQUIDACION_PAYMENT" });
    },
  });
}

/** Aprobación de Gerencia o Administración, requisito para registrar el pago. */
export function useAprobarLiquidacion() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => aprobarLiquidacion(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      qc.invalidateQueries({ queryKey: queryKeys.tesoreria.all });
      notifySuccess(undefined, { title: "Liquidación aprobada", description: "Ya se puede registrar su pago." });
    },
    onError: (error: Error) => {
      notifyError(undefined, { title: "No se pudo aprobar la liquidación", description: getErrorMessage(error), error, method: "APPROVE_LIQUIDACION" });
    },
  });
}

/** Ola 2 · O2.6 — cancelar liquidación no pagada (libera sus comisiones). */
export function useCancelarLiquidacion() {
  const qc = useQueryClient();
  const inFlightRef = useRef(false);
  return useMutation({
    mutationFn: async (p: CancelarLiquidacionParams) => {
      if (inFlightRef.current) throw new LiquidacionEnCursoError("Ya hay una cancelación de liquidación en curso.");
      inFlightRef.current = true;
      try {
        return await cancelarLiquidacion(p);
      } finally {
        inFlightRef.current = false;
      }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.comisiones.all });
      notifySuccess(undefined, {
        title: "Liquidación cancelada",
        description: "Sus comisiones volvieron a quedar como devengadas.",
      });
    },
    onError: (error: Error) => {
      if (error instanceof LiquidacionEnCursoError) return;
      notifyError(undefined, {
        title: "No se pudo cancelar la liquidación",
        description: getErrorMessage(error),
        error,
        method: "CANCEL_LIQUIDACION",
      });
    },
  });
}
