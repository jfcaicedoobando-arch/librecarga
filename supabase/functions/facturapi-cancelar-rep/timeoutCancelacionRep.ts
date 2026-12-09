/**
 * Ola 12 · R3EF-01 (espejo de REF-01 en facturas): en la rama 504 el pago
 * quedaba con `rep_cancellation_status` NULL/'none' y el cron (barre
 * `pending`/`verifying` sobre pagos_factura, entrada.ts:75-84) nunca lo
 * adoptaba. Lo marcamos `verifying` sin pisar una solicitud ya en curso.
 *
 * v13.821.6 (P1-2) — mismo contrato que `facturapi-cancelar/timeoutCancelacion.ts`:
 * el helper informa si `verifying` quedó realmente persistido (`.select()`
 * tras el `.update()`). Con `verifying` en la base el timeout es un
 * "resultado incierto ya registrado" (202, el cron/"Actualizar estado"
 * resuelven); si NO se pudo persistir el caller debe responder 5xx porque
 * nadie reconciliará el pago.
 */
import { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { confirmarMarcaTimeoutCancelacion } from "../_shared/facturapiCancelacion.ts";

export async function marcarTimeoutCancelacionRep(params: {
  supabase: SupabaseClient;
  pagoId: string;
  organizationId: string;
  usuarioId: string;
  usuarioEmail?: string;
  motivo?: string;
  op: string;
  timeoutMs: number;
}): Promise<{ persisted: boolean; cancellationStatus: string }> {
  const { supabase, pagoId, motivo } = params;
  // pagos_factura no tiene `rep_cancelacion_solicitada_en`; el guard es no
  // pisar un estatus ya activo (pending/verifying/accepted).
  const { data: actualizadas } = await supabase
    .from("pagos_factura")
    .update({
      rep_cancellation_status: "verifying",
      rep_motivo_cancel: motivo ?? null,
    })
    .eq("id", pagoId)
    .or("rep_cancellation_status.is.null,rep_cancellation_status.eq.none")
    .select("id, rep_cancellation_status");

  return await confirmarMarcaTimeoutCancelacion({
    supabase,
    tabla: "pagos_factura",
    columnaEstado: "rep_cancellation_status",
    entidadId: pagoId,
    organizationId: params.organizationId,
    usuarioId: params.usuarioId,
    usuarioEmail: params.usuarioEmail,
    accionBitacora: "facturapi_rep_cancelar_timeout",
    actualizadas,
    motivo: motivo ?? null,
    op: params.op,
    timeoutMs: params.timeoutMs,
  });
}
