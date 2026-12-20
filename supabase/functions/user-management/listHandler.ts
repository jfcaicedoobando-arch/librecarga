/**
 * Handler `list`: listado de usuarios con scope por organización.
 * Extraído de `handlers.ts` para respetar Power-of-10.
 *
 * v-defecto10: `action=list` (con email/last_sign_in/email_confirmed) queda
 * restringido a roles administrativos (admin, admin_org, super_admin). Los
 * roles operativos que sólo necesitan resolver nombres usan `list-nombres`
 * (ver `listNombresHandler.ts`), que no expone email ni señales de sesión.
 */
import { miembrosDirectorio } from "./miembrosDirectorio.ts";
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import type { HandlerCtx, AdminAccess } from "./types.ts";

const ALLOWED_ROLES = new Set(["admin", "admin_org", "super_admin"]);

/** Fila de auth expuesta al cliente (Q-05b incluye señales de invitación). */
export interface AuthUserRow {
  id: string;
  email: string;
  created_at: string;
  last_sign_in_at: string | null;
  email_confirmed_at: string | null;
  /** Cuenta desactivada por un administrador (bloqueo vigente). */
  banned_until: string | null;
  /** VB-15: permite a la UI mostrar el nombre aunque el correo falle. */
  full_name: string | null;
}

// user_metadata admite cualquier JSON. Un nombre inválido no debe interrumpir
// la verificación de otros usuarios ni exponer metadatos ajenos al contrato.
function nombreDirectorio(valor: unknown): string | null {
  return typeof valor === "string" ? valor : null;
}

export async function resolveOrgScope(
  adminClient: SupabaseClient,
  userId: string,
  isGlobalAdmin: boolean,
  adminOrgId: string | null,
): Promise<string | null> {
  if (isGlobalAdmin || adminOrgId) return adminOrgId;
  const { data: membership, error: memErr } = await adminClient
    .from("organization_members")
    .select("organization_id")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  if (memErr) throw new Error("503:No pudimos verificar tus permisos en este momento.");
  const orgId = (membership as { organization_id?: string } | null)?.organization_id ?? null;
  if (!orgId) throw new Error("403:Sin organización");
  return orgId;
}

/**
 * Verifica si el usuario tiene alguno de los roles del conjunto dado,
 * respetando la precedencia de `organization_members.role` (alineado con
 * `authorizeOrgRole`): `super_admin` global siempre pasa; si el usuario tiene
 * rol(es) efectivo(s) de organización, ésos mandan sobre el rol global.
 */
export async function tieneAlgunRol(
  adminClient: SupabaseClient,
  callerId: string,
  allowedRoles: Set<string>,
): Promise<boolean> {
  const [{ data: rolesData, error: rolesError }, { data: orgRoles, error: orgRolesError }] =
    await Promise.all([
      adminClient.from("user_roles").select("role").eq("user_id", callerId),
      adminClient.from("organization_members").select("role").eq("user_id", callerId),
    ]);
  if (rolesError || orgRolesError) {
    throw new Error("503:No pudimos verificar tus permisos en este momento.");
  }
  const globalRoles = (rolesData ?? []).map((r) => r.role).filter((r): r is string => typeof r === "string");
  if (globalRoles.includes("super_admin")) return true;
  const effectiveOrgRoles = (orgRoles ?? [])
    .map((r) => r.role)
    .filter((r): r is string => typeof r === "string" && r.length > 0 && r !== "super_admin");
  if (effectiveOrgRoles.length > 0) {
    return effectiveOrgRoles.some((r) => allowedRoles.has(r));
  }
  return globalRoles.some((r) => allowedRoles.has(r));
}

/**
 * Sentry JAVASCRIPT-REACT-3M: `listUsers()` pagina de 50 en 50 por defecto,
 * así que los usuarios fuera de la primera página quedaban sin correo
 * ("sin resolver") en la tabla de /usuarios. Recorremos todas las páginas.
 */
export async function listarTodosLosUsuarios(
  adminClient: SupabaseClient,
): Promise<AuthUserRow[]> {
  const baseRows: AuthUserRow[] = [];
  const PER_PAGE = 1000;
  const MAX_PAGES = 20;
  for (let page = 1; page <= MAX_PAGES + 1; page++) {
    const { data, error } = await adminClient.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) throw error;
    if (!Array.isArray(data?.users) || (page > MAX_PAGES && data.users.length)) throw new Error("Directorio incompleto");
    const pageUsers = data.users;
    for (const u of pageUsers) {
      baseRows.push({
        id: u.id,
        email: u.email ?? "",
        created_at: u.created_at,
        full_name: nombreDirectorio(u.user_metadata?.full_name),
        // Q-05b: permiten distinguir "Invitación pendiente" de "Activo".
        last_sign_in_at: u.last_sign_in_at ?? null,
        email_confirmed_at: u.email_confirmed_at ?? u.confirmed_at ?? null,
        banned_until: u.banned_until ?? null,
      });
    }
    if (pageUsers.length < PER_PAGE) break;
  }
  return baseRows;
}

/** Filtra el listado global a sólo los miembros de la organización dada. */
export async function filtrarPorOrganizacion(
  adminClient: SupabaseClient,
  orgId: string,
  baseRows: AuthUserRow[],
): Promise<AuthUserRow[]> {
  const allowedIds = await miembrosDirectorio(adminClient, orgId);
  return baseRows.filter((u) => allowedIds.has(u.id));
}

/** Carga puntual por lotes de los usuarios pertenecientes a `orgId` sin escanear toda la instancia Auth. */
export async function listarUsuariosPorOrganizacion(
  adminClient: SupabaseClient,
  orgId: string,
): Promise<AuthUserRow[]> {
  const userIds = Array.from(await miembrosDirectorio(adminClient, orgId));
  const rows: AuthUserRow[] = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < userIds.length; i += CHUNK_SIZE) {
    const chunk = userIds.slice(i, i + CHUNK_SIZE);
    const fetched = await Promise.all(
      chunk.map((uid) => adminClient.auth.admin.getUserById(uid)),
    );
    for (const [index, res] of fetched.entries()) {
      if (res.error) throw res.error;
      const u = res.data?.user;
      if (!u || u.id !== chunk[index]) throw new Error("Respuesta incompleta de Auth");
      rows.push({
        id: u.id,
        email: u.email ?? "",
        created_at: u.created_at,
        full_name: nombreDirectorio(u.user_metadata?.full_name),
        last_sign_in_at: u.last_sign_in_at ?? null,
        email_confirmed_at: u.email_confirmed_at ?? u.confirmed_at ?? null,
        banned_until: u.banned_until ?? null,
      });
    }
  }
  return rows;
}

export async function handleList(ctx: HandlerCtx, admin: AdminAccess): Promise<Response> {
  const { cors, log, callerId, adminClient } = ctx;

  if (!admin.isGlobalAdmin && !admin.orgId) {
    log.finish(403, "role_not_allowed", { user_id: callerId });
    return errorResponse("Solo administradores pueden listar usuarios", 403, cors);
  }

  let orgId: string | null;
  try {
    orgId = await resolveOrgScope(adminClient, callerId, admin.isGlobalAdmin, admin.orgId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "403:Sin organización";
    const status = msg.startsWith("503:") ? 503 : 403;
    log.finish(status, status === 503 ? "permissions_unavailable" : "no_org_membership", { user_id: callerId });
    return errorResponse(msg.replace(/^(?:403|503):/, ""), status, cors);
  }

  let result: AuthUserRow[];
  try {
    result = !admin.isGlobalAdmin && orgId
      ? await listarUsuariosPorOrganizacion(adminClient, orgId)
      : await listarTodosLosUsuarios(adminClient);
  } catch {
    log.finish(503, "directory_unavailable", { user_id: callerId, organization_id: orgId });
    return errorResponse("No se pudo verificar el directorio de usuarios. Vuelve a intentarlo.", 503, cors);
  }

  log.finish(200, "users_listed", {
    user_id: callerId,
    organization_id: orgId ?? null,
    payload: { count: result.length, scope: admin.isGlobalAdmin ? "global" : "org" },
  });
  return jsonResponse(result, 200, cors);
}
