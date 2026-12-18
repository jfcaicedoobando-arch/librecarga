/**
 * Queries/mutations contra `public.notificaciones_internas` y su canal realtime.
 * Los hooks consumen este servicio en lugar de importar `supabase` directamente.
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { unwrapOr, run } from "@/lib/supabase/response";
import type { Database } from "@/integrations/supabase/types";

export type NotificacionInterna =
  Database["public"]["Tables"]["notificaciones_internas"]["Row"];

const MAX_RECIENTES = 50;

export async function contarNoLeidas(userId: string, organizationId?: string | null) {
  let q = supabase.from("notificaciones_internas").select("id", { head: true, count: "exact" })
    .eq("usuario_id", userId).eq("leida", false);
  if (organizationId) q = q.eq("organization_id", organizationId);
  const { count, error } = await q;
  if (error) throw error;
  if (count == null) throw new Error("Conteo de avisos no disponible");
  return count;
}

export async function fetchNotificaciones(
  userId: string,
  organizationId?: string | null,
  pagina?: number,
): Promise<NotificacionInterna[]> {
  const consulta = () => {
    let query = supabase.from("notificaciones_internas").select("*").eq("usuario_id", userId);
    if (organizationId) query = query.eq("organization_id", organizationId);
    return query.order("created_at", { ascending: false }).order("id");
  };
  if (pagina != null && pagina >= 0) {
    const inicio = pagina * MAX_RECIENTES;
    return unwrapOr(consulta().eq("leida", false).range(inicio, inicio + MAX_RECIENTES - 1), []);
  }
  const recientes = await unwrapOr(consulta().range(0, MAX_RECIENTES - 1), []);
  if (pagina != null || recientes.length < MAX_RECIENTES) return recientes;
  const pendientes = await leerTodasLasPaginas("notificaciones.internasPendientes", (desde, hasta) =>
    consulta().eq("leida", false).range(desde, hasta));
  const visibles = new Set(recientes.map((aviso) => aviso.id));
  return [...recientes, ...pendientes.filter((aviso) => !visibles.has(aviso.id))];
}

export async function marcarLeida(id: string): Promise<void> {
  await run(
    supabase
      .from("notificaciones_internas")
      .update({ leida: true, leida_at: new Date().toISOString() })
      .eq("id", id),
  );
}

export async function marcarTodasLeidas(
  userId: string,
  organizationId?: string | null,
): Promise<void> {
  let query = supabase
    .from("notificaciones_internas")
    .update({ leida: true, leida_at: new Date().toISOString() })
    .eq("usuario_id", userId)
    .eq("leida", false);
  if (organizationId) {
    query = query.eq("organization_id", organizationId);
  }
  await run(query);
}

function uniqueRealtimeSuffix(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/** Suscribe al canal realtime; devuelve función de cleanup. */
export function subscribeNotificaciones(userId: string, onChange: () => void): () => void {
  const channel = supabase
    .channel(`notif-internas-${userId}-${uniqueRealtimeSuffix()}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "notificaciones_internas",
        filter: `usuario_id=eq.${userId}`,
      },
      () => onChange(),
    )
    .subscribe();
  return () => { void supabase.removeChannel(channel); };
}
