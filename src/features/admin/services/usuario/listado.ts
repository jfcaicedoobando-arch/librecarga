/**
 * Listado de miembros de la organización: combina `organization_members`
 * con la edge function `user-management` (action: "list") para resolver
 * emails y fechas de alta de auth.
 */
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import type { AppRole } from "@/types/appRole";
import { UNRESOLVED_EMAIL } from "./constants";
import { logger } from "@/lib/observability/logger";

/** Estado de la cuenta dentro de la organización (Q-05b). */
export type EstadoInvitacion = "activo" | "pendiente" | "desactivado" | "desconocido";

export interface UserRow {
  user_id: string;
  email: string;
  /** VB-15: nombre de `user_metadata.full_name`, usado como fallback visual
   *  cuando el correo no pudo resolverse. `null` si no existe. */
  full_name?: string | null;
  role: AppRole;
  created_at: string;
  /** "pendiente" = invitado pero nunca inició sesión / sin confirmar correo. */
  estado: EstadoInvitacion;
  /** U-01: organización a la que pertenece la membresía. */
  organization_id: string;
  organizacion_nombre: string;
}

interface OrgMemberRow {
  user_id: string;
  role: string;
  created_at: string | null;
  organization_id: string;
  organizations: { nombre: string | null } | null;
}

interface ListUsersRow {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at?: string | null;
  email_confirmed_at?: string | null;
  banned_until?: string | null;
  /** VB-15: la edge function expone `user_metadata.full_name` (opcional). */
  full_name?: string | null;
}

/** Deriva el estado de invitación a partir de las señales de auth. */
export function derivarEstado(row: ListUsersRow | undefined, ahora = Date.now()): EstadoInvitacion {
  if (!row) return "desconocido";
  if (row.banned_until && Date.parse(row.banned_until) > ahora) return "desactivado";
  if (row.last_sign_in_at) return "activo";
  if (row.email_confirmed_at) return "activo";
  return "pendiente";
}

/**
 * Registra qué resultados de `fetchUsuariosOrganizacion` sufrieron fallo en
 * `user-management` (action: "list") por red/edge, ligado a la referencia
 * del arreglo devuelto para evitar carreras entre consultas concurrentes.
 */
const failedDirectoryResults = new WeakSet<readonly UserRow[]>();

export function directorioUsuariosFallo(rows: readonly UserRow[]): boolean {
  return failedDirectoryResults.has(rows);
}

async function cargarDirectorioAuth(): Promise<{
  authMap: Record<string, ListUsersRow>;
  directoryFailed: boolean;
}> {
  const authMap: Record<string, ListUsersRow> = {};
  let directoryFailed = false;
  try {
    const { data: usersData, error: fnError } = await invokeUserManagement({ action: "list" });
    if (fnError) {
      directoryFailed = true;
      logger.warn("fetchUsuariosOrganizacion", "user-management invoke error:", fnError);
    } else if (Array.isArray(usersData)) {
      (usersData as ListUsersRow[]).forEach((u) => {
        authMap[u.id] = u;
      });
    }
  } catch (err) {
    // Mantenemos la tabla funcional con placeholder UNRESOLVED_EMAIL.
    directoryFailed = true;
    logger.warn("fetchUsuariosOrganizacion", "user-management threw:", err);
  }
  return { authMap, directoryFailed };
}

/**
 * Lista los miembros de una organización.
 *
 * U-01 (auditoría 2026-07-30): `orgId` es obligatorio en la práctica para
 * cualquier usuario que no sea `super_admin`. Si se omite (super_admin viendo
 * todas las organizaciones), cada fila trae `organizacion_nombre` para que la
 * tabla pueda atribuir correctamente el usuario.
 */
export async function fetchUsuariosOrganizacion(orgId?: string | null): Promise<UserRow[]> {
  // Ola 3 · P2 (fail-closed): sin organización activa NO listamos nada. Antes
  // se omitía el filtro y el listado traía usuarios de todas las orgs.
  if (!orgId) throw new Error("LC_ORG_REQUERIDA");
  const members = await leerTodasLasPaginas<OrgMemberRow>("admin.usuarios", (desde, hasta) => supabase
    .from("organization_members")
    .select("user_id, role, created_at, organization_id, organizations(nombre)")
    .eq("organization_id", orgId)
    .order("created_at", { ascending: false }).order("user_id").range(desde, hasta));
  const { authMap, directoryFailed } = await cargarDirectorioAuth();

  const rows: UserRow[] = members.map((m) => ({
    user_id: m.user_id,
    email: authMap[m.user_id]?.email || UNRESOLVED_EMAIL,
    full_name: authMap[m.user_id]?.full_name ?? null,
    role: m.role as AppRole,
    created_at: authMap[m.user_id]?.created_at || m.created_at || "",
    estado: derivarEstado(authMap[m.user_id]),
    organization_id: m.organization_id,
    organizacion_nombre: m.organizations?.nombre ?? "—",
  }));
  if (directoryFailed || rows.some((r) => r.email === UNRESOLVED_EMAIL)) {
    failedDirectoryResults.add(rows);
  }
  return rows;
}
