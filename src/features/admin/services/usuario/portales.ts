/**
 * Listados de usuarios vinculados a portales externos (Cliente / Agente).
 *
 * v13.135.23 — agregado en respuesta a que los agentes invitados al Portal
 * Agente no aparecían en `/usuarios` (esa página sólo lee
 * `organization_members`). Aquí leemos `client_users` / `agente_users` y
 * resolvemos el email vía la edge `user-management` action `list`.
 */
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


/**
 * v13.135.24 — Resuelve emails de portales vía la acción dedicada
 * `list-portal-emails`. Antes usábamos `list`, que sólo devuelve miembros
 * de la organización, dejando vacíos los emails de portal cliente/agente.
 */
async function fetchPortalEmailMap(userIds: string[]): Promise<Record<string, string>> {
  const emailMap: Record<string, string> = {};
  if (userIds.length === 0) return emailMap;
  try {
    const { data, error } = await invokeUserManagement({ action: "list-portal-emails", user_ids: userIds });
    if (error) {
      logger.warn("portales", "list-portal-emails invoke error:", error);
      return emailMap;
    }
    if (Array.isArray(data)) {
      correosPortal.parse(data).forEach((u) => {
        emailMap[u.id] = u.email;
      });
    }
  } catch (err) {
    logger.warn("portales", "list-portal-emails threw:", err);
  }
  return emailMap;
}




/** P2 (fail-closed): sin organización activa no se lista nada. */
export async function fetchUsuariosPortalCliente(
  orgId?: string | null,
): Promise<PortalClienteUserRow[]> {
  if (!orgId) throw new Error("LC_ORG_REQUERIDA");
  const query = supabase
    .from("client_users")
    .select("id, user_id, cliente_id, created_at, clientes:cliente_id(nombre)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false });
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const emailMap = await fetchPortalEmailMap(rows.map((r) => r.user_id));
  return rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    cliente_id: r.cliente_id,
    cliente_nombre: r.clientes?.nombre ?? "—",
    email: emailMap[r.user_id] ?? UNRESOLVED_EMAIL,
    created_at: r.created_at ?? "",
  }));
}

/** P2 (fail-closed): sin organización activa no se lista nada. */
export async function fetchUsuariosPortalAgente(
  orgId?: string | null,
): Promise<PortalAgenteUserRow[]> {
  if (!orgId) throw new Error("LC_ORG_REQUERIDA");
  const query = supabase
    .from("agente_users")
    .select("id, user_id, agente_id, created_at, costeo_agentes:agente_id(nombre)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false });
  const { data, error } = await query;
  if (error) throw error;
  const rows = data ?? [];
  const emailMap = await fetchPortalEmailMap(rows.map((r) => r.user_id));
  return rows.map((r) => ({
    id: r.id,
    user_id: r.user_id,
    agente_id: r.agente_id,
    agente_nombre: r.costeo_agentes?.nombre ?? "—",
    email: emailMap[r.user_id] ?? UNRESOLVED_EMAIL,
    created_at: r.created_at ?? "",
  }));
}
