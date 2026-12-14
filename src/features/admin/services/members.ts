/**
 * Miembros de organización y usuarios globales para la consola super admin.
 *
 * `fetchAvailableUsers`/`UserOption` viven ahora en `@/features/admin/services/usuario/availableUsers`
 * (v13.56.2 — auditoría paso 6). Aquí se re-exportan para mantener compatibilidad
 * con consumidores existentes (`useOrgMembersMutations`, tests).
 */
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import { unwrap, unwrapOr, run } from "@/lib/supabase/response";
import type { AppRole } from "@/types/appRole";
import { fetchAvailableUsers } from "@/features/admin/services/usuario/availableUsers";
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
  const members = (await unwrap(
    supabase
      .from("organization_members")
      .select("user_id, role, organization_id")
      .order("user_id"),
  ));

  const orgs = (await unwrapOr(
    supabase.from("organizations").select("id, nombre"),
    [],
  ));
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
  const data = (await unwrapOr(
    supabase
      .from("organization_members")
      .select("id, user_id, role")
      .eq("organization_id", orgId)
      .order("created_at"),
    [],
  ));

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
  await run(supabase.from("organization_members").update({ role }).eq("id", memberId));
  await registrarActividad({
    modulo: "usuarios",
    accion: "Cambió rol de usuario",
    entidadId: memberId,
    detalles: { role },
  });
}

export async function removeOrgMember(memberId: string): Promise<void> {
  await run(supabase.from("organization_members").delete().eq("id", memberId));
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
  const { error } = await invokeUserManagement({
      action: "create",
      email: input.email,
      password: input.password,
      role: input.role,
      organization_id: input.organizationId,
    });
  if (error) throw error;
  await registrarActividad({
    modulo: "usuarios",
    accion: "Creó usuario",
    entidadNombre: input.email,
    detalles: { role: input.role, organizationId: input.organizationId },
  });
}
