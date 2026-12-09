/**
 * Utilidades compartidas para los flujos de cancelación CFDI en FacturAPI
 * (`facturapi-cancelar`, `facturapi-cancelar-rep`,
 * `facturapi-cancelar-nota-credito`).
 *
 * Centraliza: motivos SAT, estados reconciliables tras timeout, verificación
 * post-update de marcas `verifying`, manejo de fallos inciertos/502 y respuestas
 * HTTP terminales comunes sin alterar el contrato de cada endpoint.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { registrarBitacoraEdge } from "./bitacora.ts";
import {
  describeFacturapiError,
  extractFacturapiMessage,
  type FacturapiErrorDetail,
} from "./facturapiClient.ts";
import { esFalloCancelacionIncierto } from "./facturapiErrorClasificacion.ts";
import { jsonResponse } from "./response.ts";

export {
  interpretarCancelacionFacturapi,
  type FapiCancelResponse,
} from "./facturapiCancellationOutcome.ts";

export const MOTIVOS_CANCELACION_SAT = new Set(["01", "02", "03", "04"]);

/** Estados que garantizan que el cron de reconciliación adoptará el registro. */
export const ESTADOS_CANCELACION_RECONCILIABLES = ["pending", "verifying"];

export interface MarcaTimeoutCancelacionResult {
  persisted: boolean;
  cancellationStatus: string;
}

/**
 * Completa el marcado de timeout/fallo incierto tras intentar el UPDATE
 * condicional: si no tocó filas lee el estado actual para saber si ya estaba
 * reconciliable (`pending`/`verifying`) y registra el evento en bitácora.
 */
export async function confirmarMarcaTimeoutCancelacion(params: {
  supabase: SupabaseClient;
  tabla: "facturas" | "pagos_factura" | "factura_notas_credito";
  columnaEstado: "cancellation_status" | "rep_cancellation_status";
  entidadId: string;
  organizationId: string;
  usuarioId: string;
  usuarioEmail?: string;
  accionBitacora: string;
  actualizadas: unknown[] | null;
  motivo?: string | null;
  op: string;
  timeoutMs: number;
}): Promise<MarcaTimeoutCancelacionResult> {
  const { supabase, tabla, columnaEstado, entidadId } = params;
  let persisted = Array.isArray(params.actualizadas) && params.actualizadas.length > 0;
  let cancellationStatus = persisted ? "verifying" : "none";

  if (!persisted) {
    const { data: fila } = await supabase
      .from(tabla)
      .select(columnaEstado)
      .eq("id", entidadId)
      .maybeSingle();
    const raw = (fila as Record<string, unknown> | null)?.[columnaEstado];
    cancellationStatus = (typeof raw === "string" ? raw : "none").toLowerCase();
    persisted = ESTADOS_CANCELACION_RECONCILIABLES.includes(cancellationStatus);
  }

  await registrarBitacoraEdge(supabase, {
    organizationId: params.organizationId,
    usuarioId: params.usuarioId,
    usuarioEmail: params.usuarioEmail,
    modulo: "facturacion",
    accion: params.accionBitacora,
    entidadId,
    detalles: {
      op: params.op,
      timeout_ms: params.timeoutMs,
      motivo: params.motivo ?? null,
      persisted,
      cancellation_status: cancellationStatus,
    },
  });

  return { persisted, cancellationStatus };
}

/**
 * Maneja una excepción no-timeout de `invoices.cancel`: si el status HTTP/red
 * es incierto (5xx/408/0), intenta marcar `verifying` y responder 202 para que
 * el cron reconcilie; de lo contrario escribe bitácora y responde 502.
 */
export async function manejarFalloCancelacionFacturapi(params: {
  err: unknown;
  supabase: SupabaseClient;
  organizationId: string;
  usuarioId: string;
  usuarioEmail?: string;
  entidadId: string;
  accionBitacora: string;
  marcarIncierto: () => Promise<MarcaTimeoutCancelacionResult>;
  mensajeIncierto: string;
  enriquecerError?: (
    detail: FacturapiErrorDetail,
    status: number,
  ) => Record<string, unknown>;
  detallesBitacora?: (
    status: number,
    detail: FacturapiErrorDetail,
  ) => Record<string, unknown>;
  cors?: Record<string, string>;
}): Promise<Response> {
  const { status, detail } = describeFacturapiError(params.err);
  if (esFalloCancelacionIncierto(status)) {
    const marca = await params.marcarIncierto();
    if (marca.persisted) {
      return jsonResponse({
        ok: true,
        pending: true,
        uncertain: true,
        cancellation_status: marca.cancellationStatus,
        message: params.mensajeIncierto,
      }, 202, params.cors);
    }
  }
  await registrarBitacoraEdge(params.supabase, {
    organizationId: params.organizationId,
    usuarioId: params.usuarioId,
    usuarioEmail: params.usuarioEmail,
    modulo: "facturacion",
    accion: params.accionBitacora,
    entidadId: params.entidadId,
    detalles: params.detallesBitacora
      ? params.detallesBitacora(status, detail)
      : { status, response: detail },
  });
  const extraPayload = params.enriquecerError
    ? params.enriquecerError(detail, status)
    : { message: extractFacturapiMessage(detail, status) };
  return jsonResponse({ error: "facturapi_error", status, ...extraPayload }, 502, params.cors);
}

export function respuestaCancelacionRechazada(
  cancellationStatus: string,
  mensajeRechazo: string,
  cors?: Record<string, string>,
): Response {
  return jsonResponse({
    ok: false,
    cancellation_status: cancellationStatus,
    message: cancellationStatus === "expired"
      ? "El plazo de 72 h expiró sin respuesta del receptor. Reintenta la solicitud."
      : mensajeRechazo,
  }, 409, cors);
}

export function respuestaCancelacionPendiente(params: {
  cancellationStatus: string;
  message: string;
  extra?: Record<string, unknown>;
  cors?: Record<string, string>;
}): Response {
  return jsonResponse({
    ok: true,
    pending: true,
    cancellation_status: params.cancellationStatus,
    ...(params.extra ?? {}),
    message: params.message,
  }, 200, params.cors);
}

export function respuestaEstadoCancelacionDesconocido(
  cancellationStatus: string,
  invoiceStatus: string,
  cors?: Record<string, string>,
): Response {
  return jsonResponse({
    ok: false,
    cancellation_status: cancellationStatus,
    message: `FacturApi devolvió un estado inesperado: ${cancellationStatus || invoiceStatus}.`,
  }, 502, cors);
}
