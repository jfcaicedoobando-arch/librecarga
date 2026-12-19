/**
 * Mutaciones de usuarios (cambio de rol y bajas) vía edge function
 * `user-management`. El alta vive en `./mutaciones.alta.ts` y los helpers de
 * sesión en `./mutaciones.auth.ts` (límite de 200 líneas, Power of 10).
 */
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import type { AppRole } from "@/types/appRole";
import { registrarActividad } from "@/services/bitacora/registrar";
import { resetRedirectUrl } from "./mutaciones.auth";
import { errorDeEdgeFunction } from "./mutaciones.errores";

export {
  createUserViaEdgeFunction,
  type CreateUserParams,
} from "./mutaciones.alta";

/**
 * Cambia el rol de un usuario dentro de UNA organización.
 *
 * U-02 (auditoría 2026-07-30): el filtro incluye `organization_id` para que un
 * usuario con membresía en varias organizaciones no vea alterado su rol en
 * todas al editarlo en una sola.
 */
export async function updateUserRole(
  userId: string,
  newRole: AppRole,
  organizationId: string,
): Promise<void> {
  if (!organizationId) throw new Error("LC_ORG_REQUERIDA");
  const { data, error } = await supabase
    .from("organization_members")
    .update({ role: newRole })
    .eq("user_id", userId)
    .eq("organization_id", organizationId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new Error("No se actualizó el rol: no tienes permiso o el usuario no pertenece a la organización.");
  }
}

export async function deleteUserViaEdgeFunction(userId: string): Promise<unknown> {
  const { data, error } = await invokeUserManagement<{ error?: string }>({ action: "delete", user_id: userId });
  if (error) throw await errorDeEdgeFunction(error, "No se pudo eliminar el usuario. Reintenta en unos minutos.");
  if (data?.error) throw new Error(data.error);
  await registrarActividad({
    modulo: "usuarios",
    accion: "Eliminó usuario",
    entidadId: userId,
  });
  return data;
}

export async function deleteUserViaEdgeFunctionAuth(userId: string): Promise<unknown> {
  const res = await invokeUserManagement({ action: "delete", user_id: userId });
  if (res.error) throw await errorDeEdgeFunction(res.error, "No se pudo eliminar el usuario. Reintenta en unos minutos.");
  const body = res.data as { error?: string };
  if (body?.error) throw new Error(body.error);
  return body;
}

/** U-03: quita la membresía del usuario sin borrar su cuenta ni su historial. */
export async function quitarDeOrganizacion(
  userId: string,
  organizationId: string,
): Promise<void> {
  const { data, error } = await supabase
    .from("organization_members")
    .delete()
    .eq("user_id", userId)
    .eq("organization_id", organizationId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) {
    throw new Error("No se quitó el usuario: no tienes permiso o no pertenece a la organización.");
  }
  await registrarActividad({
    modulo: "usuarios",
    accion: "Quitó usuario de organización",
    entidadId: userId,
    detalles: { organizationId },
  });
}

/** U-03: dispara el correo de restablecimiento de contraseña para el usuario. */
export async function enviarResetPassword(userId: string): Promise<void> {
  const res = await invokeUserManagement({
    action: "reset-password",
    user_id: userId,
    redirect_to: resetRedirectUrl(),
  });
  if (res.error) throw await errorDeEdgeFunction(res.error, "No se pudo enviar el correo. Reintenta en unos minutos.");
  const body = res.data as { error?: string };
  if (body?.error) throw new Error(body.error);
  await registrarActividad({
    modulo: "usuarios",
    accion: "Envió correo de restablecimiento de contraseña",
    entidadId: userId,
  });
}

/** Desactiva (bloquea el acceso) o reactiva una cuenta sin borrarla. */
export async function cambiarAccesoUsuario(userId: string, activo: boolean): Promise<void> {
  const res = await invokeUserManagement({ action: "set-active", user_id: userId, activo });
  if (res.error) throw await errorDeEdgeFunction(res.error, "No se pudo cambiar el acceso. Reintenta en unos minutos.");
  const body = res.data as { error?: string };
  if (body?.error) throw new Error(body.error);
  await registrarActividad({
    modulo: "usuarios",
    accion: activo ? "Reactivó usuario" : "Desactivó usuario",
    entidadId: userId,
  });
}
