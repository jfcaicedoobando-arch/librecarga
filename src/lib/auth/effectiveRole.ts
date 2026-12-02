import type { AppRole } from "@/types/appRole";

/**
 * Resuelve el rol efectivo del usuario a partir del rol global y del rol de
 * organización: `super_admin` global se conserva siempre, `orgRole === "super_admin"`
 * se ignora como blindaje de plataforma, y para el resto prevalece `orgRole`.
 */
export function resolveEffectiveRole(
  role: AppRole | null | undefined,
  orgRole: AppRole | null | undefined,
): AppRole | null {
  if (role === "super_admin") return "super_admin";
  const orgRoleSeguro = orgRole === "super_admin" ? null : (orgRole ?? null);
  return orgRoleSeguro ?? role ?? null;
}
