import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";

function assertAuthQueryOk(error: unknown, scope: string, table: string): void {
  if (!error) return;
  const errObj = error as { code?: unknown; status?: unknown } | null;
  console.error("[auth] db_error_permission_check", {
    scope,
    table,
    code: typeof errObj?.code === "string" ? errObj.code : undefined,
    status: typeof errObj?.status === "number" ? errObj.status : undefined,
  });
  throw new Error("503:No pudimos verificar tus permisos en este momento.");
}

/**
 * Verifica si el usuario es admin de PLATAFORMA (`super_admin`) o admin de
 * organización. Retorna { isGlobalAdmin, orgId }.
 *
 * R2 seguridad · P1 (alineado con Ola 9 · A13): el rol global legacy `admin`
 * ya NO otorga acceso cross-org — antes se equiparaba a `super_admin` y
 * `isGlobalAdmin` habilita alta/baja de usuarios y recordatorios en CUALQUIER
 * organización. Un `admin` legacy conserva permisos de administrador
 * únicamente donde tenga membresía admin/admin_org (segunda rama de abajo),
 * igual que ya hacen `authorizeOrgMembership` y `authorizeOrgRole`.
 */
export async function checkAdminAccess(
  adminClient: SupabaseClient,
  userId: string,
  targetOrgId?: string | null,
): Promise<{ isGlobalAdmin: boolean; orgId: string | null }> {
  const { data: roleData, error: roleError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  assertAuthQueryOk(roleError, "checkAdminAccess", "user_roles");

  const isGlobalAdmin = !!roleData;

  if (isGlobalAdmin) {
    if (targetOrgId) {
      const { data: targetOrg, error: targetOrgError } = await adminClient
        .from("organization_members")
        .select("organization_id")
        .eq("user_id", userId)
        .eq("organization_id", targetOrgId)
        .maybeSingle();
      assertAuthQueryOk(targetOrgError, "checkAdminAccess", "organization_members");
      return { isGlobalAdmin: true, orgId: targetOrg?.organization_id ?? targetOrgId };
    }
    const { data: orgMember, error: orgMemberError } = await adminClient
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", userId)
      .limit(1)
      .maybeSingle();
    assertAuthQueryOk(orgMemberError, "checkAdminAccess", "organization_members");
    return { isGlobalAdmin: true, orgId: orgMember?.organization_id ?? null };
  }

  let orgQuery = adminClient
    .from("organization_members")
    .select("role, organization_id")
    .eq("user_id", userId)
    .in("role", ["admin", "admin_org"]);
  if (targetOrgId) {
    orgQuery = orgQuery.eq("organization_id", targetOrgId);
  }
  const { data: orgData, error: orgError } = await orgQuery.limit(1).maybeSingle();
  assertAuthQueryOk(orgError, "checkAdminAccess", "organization_members");

  if (!orgData) {
    return { isGlobalAdmin: false, orgId: null };
  }
  return { isGlobalAdmin: false, orgId: orgData.organization_id };
}

/**
 * Verifica que `userId` pertenezca a la organización `organizationId`.
 * Retorna true si es super_admin/admin global (acceso cross-org) o si es
 * miembro directo. Usar con `adminClient` (service_role) para evitar RLS.
 */
export async function authorizeOrgMembership(
  adminClient: SupabaseClient,
  userId: string,
  organizationId: string,
): Promise<boolean> {
  // Ola 9 · A13: sólo `super_admin` es rol de PLATAFORMA con acceso cross-org.
  // El `admin` global es un rol legacy de organización y ya NO abre otras orgs;
  // debe validarse por membresía, igual que `authorizeOrgRole`.
  const { data: superRole, error: superError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  assertAuthQueryOk(superError, "authorizeOrgMembership", "user_roles");
  if (superRole) return true;

  const { data: member, error: memberError } = await adminClient
    .from("organization_members")
    .select("id")
    .eq("user_id", userId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  assertAuthQueryOk(memberError, "authorizeOrgMembership", "organization_members");
  return !!member;
}

/**
 * FIX C2 (S5-02) + A13 (Ola 4) — Membresía + rol efectivo. Semántica:
 *   1) `super_admin` global (`user_roles`) → acceso cross-org (rol de plataforma).
 *   2) Miembro de la org cuyo `organization_members.role` (rol efectivo)
 *      está en `rolesPermitidos`.
 *   3) Miembro SIN rol de organización: se respalda en el rol global
 *      (incluye `admin` global).
 * Si la membresía tiene rol, éste manda: una democión a nivel organización
 * revoca el acceso aunque el rol global heredado (incluido `admin`) siga
 * siendo permisivo. `super_admin` en `organization_members` se ignora: es un
 * rol de plataforma y no puede otorgarse desde una organización.
 */
export async function authorizeOrgRole(
  adminClient: SupabaseClient,
  userId: string,
  organizationId: string,
  rolesPermitidos: readonly string[],
): Promise<boolean> {
  const { data: superRole, error: superError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .eq("role", "super_admin")
    .maybeSingle();
  assertAuthQueryOk(superError, "authorizeOrgRole", "user_roles");
  if (superRole) return true;

  const { data: member, error: memberError } = await adminClient
    .from("organization_members")
    .select("role")
    .eq("user_id", userId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  assertAuthQueryOk(memberError, "authorizeOrgRole", "organization_members");
  if (!member) return false;
  // M1 — `super_admin` es rol de plataforma: si aparece en `organization_members`
  // (dato legacy o mal asignado) se ignora y se cae al rol global.
  const rolOrg = member.role === "super_admin" ? null : member.role;
  // El rol de la organización es la fuente de verdad cuando existe.
  if (rolOrg) return rolesPermitidos.includes(rolOrg);

  const { data: globalRole, error: globalError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId)
    .in("role", ["admin", ...rolesPermitidos] as string[])
    .maybeSingle();
  assertAuthQueryOk(globalError, "authorizeOrgRole", "user_roles");
  return !!globalRole;
}

/**
 * v13.458.0 — Autoriza a un usuario del portal de clientes sobre un CFDI.
 * Los clientes no son miembros de la organización (no tienen fila en
 * `organization_members`), su vínculo vive en `client_users`. Se exige que el
 * usuario esté ligado al mismo `cliente_id` del documento y a su organización.
 */
export async function authorizePortalCliente(
  adminClient: SupabaseClient,
  userId: string,
  clienteId: string | null,
  organizationId: string,
): Promise<boolean> {
  if (!clienteId) return false;
  const { data, error } = await adminClient
    .from("client_users")
    .select("id")
    .eq("user_id", userId)
    .eq("cliente_id", clienteId)
    .eq("organization_id", organizationId)
    .maybeSingle();
  assertAuthQueryOk(error, "authorizePortalCliente", "client_users");
  return !!data;
}
