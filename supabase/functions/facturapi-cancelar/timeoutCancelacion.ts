/**
 * REF-01: manejo del timeout de `invoices.cancel`.
 *
 * En la rama 504 la fila local quedaba en `cancellation_status='none'`, así que
 * el cron `facturapi-reconciliar-cancelaciones` (que sólo barre
 * `pending`/`verifying`) nunca la adoptaba: si Facturapi sí procesó la
 * cancelación y la respuesta se perdió, la factura quedaba vigente localmente
 * para siempre. Aquí la marcamos `verifying` + bitácora, en paridad con
 * `facturapi-cancelar-rep` y `facturapi-cancelar-nota-credito`.
 *
 * v13.821.6 — El helper ahora informa si el estado `verifying` quedó realmente
 * persistido. Con `verifying` en la base, el timeout es un "resultado incierto
 * ya registrado" (respuesta 202 y el cron/`Verificar estatus` resuelven), no un
 * fallo. Si NO se pudo persistir, el caller debe responder error 5xx observable
 * porque nadie reconciliará la factura.
 */
import { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { confirmarMarcaTimeoutCancelacion } from "../_shared/facturapiCancelacion.ts";

export async function marcarTimeoutCancelacion(params: {
  supabase: SupabaseClient;
  facturaId: string;
  organizationId: string;
  usuarioId: string;
  usuarioEmail?: string;
  motivo: string;
  op: string;
  timeoutMs: number;
}): Promise<{ persisted: boolean; cancellationStatus: string }> {
  const { supabase, facturaId, motivo } = params;
  // El guard `.is("cancelacion_solicitada_en", null)` evita pisar una solicitud
  // de cancelación previa que ya esté en curso.
  const { data: actualizadas } = await supabase
    .from("facturas")
    .update({
      cancellation_status: "verifying",
      cancelacion_motivo: motivo,
      cancelacion_solicitada_en: new Date().toISOString(),
    })
    .eq("id", facturaId)
    .is("cancelacion_solicitada_en", null)
    .select("id, cancellation_status");

  return await confirmarMarcaTimeoutCancelacion({
    supabase,
    tabla: "facturas",
    columnaEstado: "cancellation_status",
    entidadId: facturaId,
    organizationId: params.organizationId,
    usuarioId: params.usuarioId,
    usuarioEmail: params.usuarioEmail,
    accionBitacora: "facturapi_cancelar_timeout",
    actualizadas,
    motivo,
    op: params.op,
    timeoutMs: params.timeoutMs,
  });
}
