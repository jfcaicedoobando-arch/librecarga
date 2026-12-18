/**
 * Servicio Portal — Notificaciones del cliente.
 */
import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { unwrapOr, run } from "@/lib/supabase/response";
import type { NotificacionCliente } from "@/features/portal/types/portal";

export async function contarPendientesCliente() {
  const { count, error } = await supabase.from("notificaciones_cliente")
    .select("id", { head: true, count: "exact" }).is("leida_at", null);
  if (error) throw error;
  if (count == null) throw new Error("Conteo de avisos no disponible");
  return count;
}

export async function fetchNotificacionesCliente(pagina?: number): Promise<NotificacionCliente[]> {
  const limite = 50;
  const consulta = () => supabase.from("notificaciones_cliente")
    .select("id, tipo, titulo, mensaje, url, leida_at, embarque_id, factura_id, created_at")
    .order("created_at", { ascending: false }).order("id");
  if (pagina != null && pagina >= 0) {
    const inicio = pagina * limite;
    return unwrapOr(consulta().is("leida_at", null).range(inicio, inicio + limite - 1), []);
  }
  const recientes = await unwrapOr(consulta().limit(limite), []);
  if (pagina != null || recientes.length < limite) return recientes;
  const pendientes = await leerTodasLasPaginas("portal.notificacionesPendientes", (desde, hasta) =>
    consulta().is("leida_at", null).range(desde, hasta));
  const visibles = new Set(recientes.map((aviso) => aviso.id));
  return [...recientes, ...pendientes.filter((aviso) => !visibles.has(aviso.id))];
}

export async function marcarNotificacionLeida(id: string): Promise<void> {
  await run(supabase.rpc("notificacion_cliente_marcar_leida", { p_id: id }));
}

export async function marcarTodasNotificacionesLeidas(): Promise<void> {
  await run(supabase.rpc("notificaciones_cliente_marcar_todas_leidas"));
}
