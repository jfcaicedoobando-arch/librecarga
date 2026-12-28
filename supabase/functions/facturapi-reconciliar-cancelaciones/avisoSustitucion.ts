import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";

interface Sustitucion {
  id: string;
  organization_id: string;
  cancela: string;
  factura_id: string;
  pago_id: string;
  serie: string | null;
  folio: number;
}

const titulos = {
  accepted: "Sustitución de REP completada",
  rejected: "Cancelación del REP original rechazada",
  expired: "Venció la solicitud de cancelación del REP original",
};

/** Solo después de confirmar la transición. Un fallo en la campana no revierte el cierre fiscal. */
export async function avisarSustitucion(
  db: SupabaseClient,
  s: Sustitucion,
  resultado: "accepted" | "rejected" | "expired",
): Promise<void> {
  let etapa = "membresia";
  try {
    const limite = AbortSignal.timeout(5_000);
    const { data, error } = await db.from("organization_members")
      .select("user_id,organization_id")
      .eq("organization_id", s.organization_id).eq("user_id", s.cancela)
      .abortSignal(limite).maybeSingle();
    if (error) throw error;
    if (!data || data.user_id !== s.cancela || data.organization_id !== s.organization_id) return;

    etapa = "notificacion";
    const folio = (s.serie?.trim() ?? "") + s.folio;
    const mensaje = resultado === "accepted"
      ? `El REP ${folio} sustituyó al original. Se conservaron el cobro y su conciliación.`
      : `El REP ${folio} ya se timbró. Revisa ambos comprobantes con Contabilidad. No vuelvas a timbrar.`;
    // Una sola notificación por sustitución. Un reintento conserva la lectura del usuario.
    const aviso = await db.from("notificaciones_internas").upsert({
      id: s.id,
      organization_id: s.organization_id,
      usuario_id: s.cancela,
      tipo: "sustitucion_rep",
      titulo: titulos[resultado],
      mensaje,
      enlace: `/facturacion/${s.factura_id}?tab=cobros#cobro-${s.pago_id}`,
      entidad_tipo: "sustitucion_rep",
      entidad_id: s.id,
    }, { onConflict: "id", ignoreDuplicates: true }).abortSignal(limite);
    if (aviso.error) throw aviso.error;
  } catch {
    console.error("[reconciliar-cancelaciones] fallo_aviso_sustitucion_rep", { etapa, resultado });
  }
}
