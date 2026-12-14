/**
 * Listados de usuarios vinculados a portales externos (Cliente / Agente).
 *
 * v13.135.23 — agregado en respuesta a que los agentes invitados al Portal
 * Agente no aparecían en `/usuarios` (esa página sólo lee
 * `organization_members`). Aquí leemos `client_users` / `agente_users` y
 * resolvemos el email vía la acción `list-portal-emails` de `user-management`.
 */
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { correosPortal } from "@/services/userManagement/directorioSchemas";
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import { UNRESOLVED_EMAIL } from "./constants";
import { logger } from "@/lib/observability/logger";

export interface PortalClienteUserRow {
  id: string;
  user_id: string;
  cliente_id: string;
  cliente_nombre: string;
  email: string;
  created_at: string;
}

export interface PortalAgenteUserRow {
  id: string;
  user_id: string;
  agente_id: string;
  agente_nombre: string;
  email: string;
  created_at: string;
}

// Mismo límite de portalEmailsHandler. El directorio externo no usa la lista de miembros internos.
const MAX_PORTAL_EMAIL_BATCH = 200;

async function fetchPortalEmailMap(orgId: string, userIds: string[]) {
  const emails = new Map<string, string>();
  const ids = [...new Set(userIds)];
  for (let i = 0; i < ids.length; i += MAX_PORTAL_EMAIL_BATCH) {
    const lote = ids.slice(i, i + MAX_PORTAL_EMAIL_BATCH);
    try {
      const { data, error } = await invokeUserManagement({
        action: "list-portal-emails", organization_id: orgId, user_ids: lote,
      });
      if (error) {
        logger.warn("portales", "No se pudo resolver un lote de correos.");
        continue;
      }
      for (const usuario of correosPortal.parse(data)) {
        if (lote.includes(usuario.id)) emails.set(usuario.id, usuario.email);
      }
    } catch {
      logger.warn("portales", "No se pudo verificar un lote de correos.");
    }
  }
  return emails;
}

/** P2 (fail-closed): sin organización activa no se lista nada. */
export async function fetchUsuariosPortalCliente(
  orgId?: string | null,
): Promise<PortalClienteUserRow[]> {
  if (!orgId) throw new Error("LC_ORG_REQUERIDA");
  const rows = await leerTodasLasPaginas("admin.client_users", (desde, hasta) => supabase
    .from("client_users")
    .select("id, user_id, cliente_id, created_at, clientes:cliente_id(nombre)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false }).order("id")
    .range(desde, hasta));
  const emailMap = await fetchPortalEmailMap(orgId, rows.map((r) => r.user_id));
  return rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    cliente_id: r.cliente_id,
    cliente_nombre: r.clientes?.nombre ?? "—",
    email: emailMap.get(r.user_id) ?? UNRESOLVED_EMAIL,
    created_at: r.created_at ?? "",
  }));
}

/** P2 (fail-closed): sin organización activa no se lista nada. */
export async function fetchUsuariosPortalAgente(
  orgId?: string | null,
): Promise<PortalAgenteUserRow[]> {
  if (!orgId) throw new Error("LC_ORG_REQUERIDA");
  const rows = await leerTodasLasPaginas("admin.agente_users", (desde, hasta) => supabase
    .from("agente_users")
    .select("id, user_id, agente_id, created_at, costeo_agentes:agente_id(nombre)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false }).order("id")
    .range(desde, hasta));
  const emailMap = await fetchPortalEmailMap(orgId, rows.map((r) => r.user_id));
  return rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    agente_id: r.agente_id,
    agente_nombre: r.costeo_agentes?.nombre ?? "—",
    email: emailMap.get(r.user_id) ?? UNRESOLVED_EMAIL,
    created_at: r.created_at ?? "",
  }));
}
