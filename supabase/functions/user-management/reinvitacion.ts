/**
 * R2 seguridad · P1 (B-1) — Candado de toma de cuenta en las invitaciones de
 * portal (`invite_client` / `invite_agente`).
 *
 * Bug real: ambos flujos aceptaban un correo arbitrario. Si ya existía una
 * cuenta con ese correo, el flujo la "re-vinculaba": en modo `password`
 * llamaba `updateUserById({ password })` y en ambos modos forzaba
 * `user_roles.role = 'cliente' | 'agente_carga'`. Un admin de organización
 * podía así reasignar la contraseña y degradar el rol de CUALQUIER cuenta de
 * la plataforma (incluido un `super_admin` o el staff de otro tenant) con sólo
 * conocer su correo.
 *
 * Regla: una cuenta existente sólo puede re-invitarse si es una cuenta de
 * portal del mismo tipo (`rolEsperado`: `cliente` o `agente_carga`), tiene
 * al menos un vínculo en la tabla correspondiente para la organización
 * objetivo, y no tiene vínculos en otras organizaciones ni en otras tablas.
 * En cualquier otro caso se rechaza con `LC_CUENTA_NO_REINVITABLE`.
 */
// Import de tipo remoto: Deno lo resuelve sin necesidad de suprimir el chequeo.
import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { buscarUsuarioPorCorreo } from "./authUserLookup.ts";

export type RolPortalReinvitable = "cliente" | "agente_carga";

export const LC_CUENTA_NO_REINVITABLE =
  "LC_CUENTA_NO_REINVITABLE: Ese correo ya tiene una cuenta que no es de portal " +
  "de esta organización. Pide a la persona que inicie sesión con su cuenta " +
  "actual o usa otro correo.";

export function escapeLikeLiteral(val: string): string {
  return val.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}

async function validarVinculosPortal(
  adminClient: SupabaseClient,
  userId: string,
  organizationId: string,
  rolEsperado: RolPortalReinvitable,
): Promise<boolean> {
  const tablaPropia = rolEsperado === "cliente" ? "client_users" : "agente_users";
  const tablaAjena = rolEsperado === "cliente" ? "agente_users" : "client_users";
  const [propiosRes, ajenosRes, membresiasRes] = await Promise.all([
    adminClient.from(tablaPropia).select("organization_id").eq("user_id", userId),
    adminClient.from(tablaAjena).select("organization_id").eq("user_id", userId).limit(1),
    adminClient.from("organization_members").select("organization_id").eq("user_id", userId).limit(1),
  ]);
  if (propiosRes.error) throw propiosRes.error;
  if (ajenosRes.error) throw ajenosRes.error;
  if (membresiasRes.error) throw membresiasRes.error;
  const listaPropios = propiosRes.data ?? [];
  if (listaPropios.length === 0 || listaPropios.some((v) => v.organization_id !== organizationId)) {
    return false;
  }
  return (ajenosRes.data ?? []).length === 0 && (membresiasRes.data ?? []).length === 0;
}

/**
 * Valida si el correo puede invitarse/re-invitarse a la organización dada.
 * Devuelve `null` si es seguro continuar, o el mensaje de rechazo.
 */
export async function validarReinvitacionPortal(
  adminClient: SupabaseClient,
  email: string,
  organizationId: string,
  rolEsperado: RolPortalReinvitable,
): Promise<string | null> {
  const cleanEmail = email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) return LC_CUENTA_NO_REINVITABLE;
  const existing = await buscarUsuarioPorCorreo(adminClient, cleanEmail);
  const userId = existing?.id;
  // Cuenta nueva: no hay nada que tomar.
  if (!userId) return null;

  const { data: roles, error: rolesError } = await adminClient
    .from("user_roles")
    .select("role")
    .eq("user_id", userId);
  if (rolesError) throw rolesError;
  const listaRoles = (roles ?? []).map((r) => r.role);
  // Fail-closed: la cuenta existente debe tener exactamente el rol esperado.
  if (listaRoles.length === 0 || listaRoles.some((r) => r !== rolEsperado)) {
    return LC_CUENTA_NO_REINVITABLE;
  }

  return (await validarVinculosPortal(adminClient, userId, organizationId, rolEsperado))
    ? null
    : LC_CUENTA_NO_REINVITABLE;
}
