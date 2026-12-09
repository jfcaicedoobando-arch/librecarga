/**
 * Ola 12 · R3EF-01 (espejo de REF-01 en facturas): en la rama 504 la NC
 * quedaba en `cancellation_status='none'` y el cron reconciliar-cancelaciones
 * (que barre `pending`/`verifying`, entrada.ts:63-71) nunca la adoptaba.
 * Aquí la marcamos `verifying` con el mismo guard anti-pisado.
 *
 * v13.821.6 (P1-2) — mismo contrato que `facturapi-cancelar/timeoutCancelacion.ts`:
 * el helper informa si `verifying` quedó realmente persistido (`.select()`
 * tras el `.update()`). Persistido ⇒ resultado incierto ya registrado (202);
 * no persistido ⇒ el caller responde 5xx porque nadie reconciliará la NC.
 */
import { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { confirmarMarcaTimeoutCancelacion } from "../_shared/facturapiCancelacion.ts";

export async function marcarTimeoutCancelacionNc(params: {
  supabase: SupabaseClient;
  ncId: string;
  organizationId: string;
  usuarioId: string;
  usuarioEmail?: string;
  motivo?: string;
  op: string;
  timeoutMs: number;
}): Promise<{ persisted: boolean; cancellationStatus: string }> {
  const { supabase, ncId, motivo } = params;
  // El guard `.is("cancelacion_solicitada_en", null)` evita pisar una
  // solicitud de cancelación previa que ya esté en curso.
  const { data: actualizadas } = await supabase
    .from("factura_notas_credito")
    .update({
      cancellation_status: "verifying",
      cancelacion_motivo: motivo ?? null,
      cancelacion_solicitada_en: new Date().toISOString(),
    })
    .eq("id", ncId)
    .is("cancelacion_solicitada_en", null)
    .select("id, cancellation_status");

  return await confirmarMarcaTimeoutCancelacion({
    supabase,
    tabla: "factura_notas_credito",
    columnaEstado: "cancellation_status",
    entidadId: ncId,
    organizationId: params.organizationId,
    usuarioId: params.usuarioId,
    usuarioEmail: params.usuarioEmail,
    accionBitacora: "facturapi_nc_cancelar_timeout",
    actualizadas,
    motivo: motivo ?? null,
    op: params.op,
    timeoutMs: params.timeoutMs,
  });
}
