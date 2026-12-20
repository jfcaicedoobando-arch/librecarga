/**
 * Miembros de organización y usuarios globales para la consola super admin.
 *
 * `fetchAvailableUsers`/`UserOption` viven ahora en `@/features/admin/services/usuario/availableUsers`
 * (v13.56.2 — auditoría paso 6). Aquí se re-exportan para mantener compatibilidad
 * con consumidores existentes (`useOrgMembersMutations`, tests).
 */
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { unwrap } from "@/lib/supabase/response";
import type { AppRole } from "@/types/appRole";
import { fetchAvailableUsers } from "@/features/admin/services/usuario/availableUsers";
import { errorDeEdgeFunction, traducirMensajeEdge } from "@/features/admin/services/usuario/mutaciones.errores";
import { registrarActividad } from "@/services/bitacora/registrar";

export { fetchAvailableUsers };
;

export interface GlobalUserRow {
  user_id: string;
  email: string;
  org_nombre: string;
  role: string;
}

export interface OrgMemberRow {
  id: string;
  user_id: string;
  role: AppRole;
  email?: string;
}

export async function fetchAdminGlobalUsers(): Promise<GlobalUserRow[]> {
  const members = await leerTodasLasPaginas("admin.globalUsers", (desde, hasta) =>
    supabase
      .from("organization_members")
      .select("id, user_id, role, organization_id")
      .order("user_id")
      .order("id")
      .range(desde, hasta),
  );

  const orgs = (await unwrap(
    supabase.from("organizations").select("id, nombre"),
  )) ?? [];
  const orgMap: Record<string, string> = {};
  orgs.forEach((o) => { orgMap[o.id] = o.nombre; });

  const emailMap: Record<string, string> = {};
  try {
    const users = await fetchAvailableUsers();
    users.forEach((u) => { emailMap[u.id] = u.email; });
  } catch {
    /* edge function may not be available */
  }

  return members.map((m) => ({
    user_id: m.user_id,
    email: emailMap[m.user_id] || m.user_id,
    org_nombre: orgMap[m.organization_id] || m.organization_id,
    role: m.role,
  }));
}

export async function fetchOrgMembers(orgId: string): Promise<OrgMemberRow[]> {
  const data = await leerTodasLasPaginas("admin.orgMembers", (desde, hasta) =>
    supabase
      .from("organization_members")
      .select("id, user_id, role")
      .eq("organization_id", orgId)
      .order("created_at")
      .order("id")
      .range(desde, hasta),
  );

  const emailMap: Record<string, string> = {};
  try {
    const users = await fetchAvailableUsers();
    users.forEach((u) => { emailMap[u.id] = u.email; });
  } catch { /* edge function may be unavailable */ }

  return data.map((m) => ({
    ...m,
    email: emailMap[m.user_id] || m.user_id,
  }));
}

export async function updateOrgMemberRole(memberId: string, role: AppRole): Promise<void> {
  const updated = await unwrap(
    supabase.from("organization_members").update({ role }).eq("id", memberId).select("id").maybeSingle(),
  );
  if (!updated) {
    throw new Error("No se actualizó el rol: no tienes permiso o el miembro ya no existe.");
  }
  await registrarActividad({
    modulo: "usuarios",
    accion: "Cambió rol de usuario",
    entidadId: memberId,
    detalles: { role },
  });
}

export async function removeOrgMember(memberId: string): Promise<void> {
  const deleted = await unwrap(
    supabase.from("organization_members").delete().eq("id", memberId).select("id").maybeSingle(),
  );
  if (!deleted) {
    throw new Error("No se eliminó el miembro: no tienes permiso o el miembro ya no existe.");
  }
  await registrarActividad({
    modulo: "usuarios",
    accion: "Eliminó miembro de organización",
    entidadId: memberId,
  });
}

/**
 * Crea un usuario nuevo dentro de una organización vía edge function
 * `user-management` (action `create`). No exponemos un servicio para asociar
 * usuarios existentes — un usuario sólo puede pertenecer a una organización.
 */
export interface CreateOrgMemberInput {
  organizationId: string;
  email: string;
  password: string;
  role: AppRole;
}

export async function createOrgMember(input: CreateOrgMemberInput): Promise<void> {
  const { data, error } = await invokeUserManagement<{ error?: string; user?: { id?: string } }>({
    action: "create",
    email: input.email,
    password: input.password,
    role: input.role,
    organization_id: input.organizationId,
  });
  if (error) {
    throw await errorDeEdgeFunction(error, "No se pudo crear el usuario. Reintenta en unos minutos.");
  }
  if (data?.error) throw new Error(traducirMensajeEdge(data.error));
  const userId = data?.user?.id;
  if (!userId) {
    throw new Error("No se pudo completar el alta: el servicio de identidad no devolvió el usuario.");
  }
  await registrarActividad({
    modulo: "usuarios",
    accion: "Creó usuario",
    entidadId: userId,
    entidadNombre: input.email,
    detalles: { role: input.role, organizationId: input.organizationId },
  });
}
