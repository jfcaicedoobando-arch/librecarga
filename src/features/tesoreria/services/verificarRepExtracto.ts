import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";

const seleccion = z.object({ pagos: z.array(z.object({ id: z.guid(), rep: z.string().trim().min(1), fecha: z.iso.date() })).min(2) });
const mensaje = "Revisa los REP del reparto. Falta un timbre o cambió el estado de un cobro.";

// El libro no incluye el UUID ni las cancelaciones en curso. Releer únicamente los
// cobros seleccionados antes de cada escritura, sin enviar la clave local al RPC.
export async function verificarRepExtracto(clave: string) {
  const sesion = captureAuthDataScope();
  const { pagos } = seleccion.parse(JSON.parse(clave));
  const folios = new Map(pagos.map(p => [p.id, p]));
  if (!sesion.organizationId || folios.size !== pagos.length) throw new Error(mensaje);
  for (let i = 0; i < pagos.length; i += 50) {
    const ids = pagos.slice(i, i + 50).map(p => p.id);
    const { data, error } = await supabase.from("pagos_factura")
      .select("id, fecha_pago, uuid_rep, serie_rep, folio_rep, estado_rep, rep_cancellation_status, rep_cancelado_en")
      .eq("organization_id", sesion.organizationId).in("id", ids).is("deleted_at", null);
    sesion.assertCurrent();
    if (error || data?.length !== ids.length || new Set(data.map(p => p.id)).size !== ids.length || data.some(p =>
      !ids.includes(p.id) || p.folio_rep == null || folios.get(p.id)?.rep !== ((p.serie_rep ?? "") + p.folio_rep).trim() ||
      folios.get(p.id)?.fecha !== p.fecha_pago ||
      !z.guid().safeParse(p.uuid_rep).success || p.estado_rep !== "Timbrado" ||
      p.rep_cancelado_en || !["none", "rejected", "expired"].includes(p.rep_cancellation_status)
    )) throw new Error(mensaje);
  }
}
