/**
 * Alta de usuarios (crear / invitar) vía edge function `user-management`.
 * Extraído de `./mutaciones.ts` para mantener los archivos bajo el límite de
 * 200 líneas (Power of 10).
 */
import { supabase } from "@/integrations/supabase/client";
import { invokeUserManagement } from "@/services/userManagement/invoke";
import { directorioUsuariosFallo, fetchUsuariosOrganizacion } from "./listado";
import { registrarActividad } from "@/services/bitacora/registrar";
import { resetRedirectUrl } from "./mutaciones.auth";
import { errorDeEdgeFunction, traducirMensajeEdge } from "./mutaciones.errores";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";

export interface CreateUserParams {
  email: string;
  /** U-04: vacío ⇒ se envía invitación por correo (sin contraseña temporal). */
  password?: string;
  role: string;
  orgId?: string;
}

export interface CreateUserResponse {
  user?: { id: string };
  error?: string;
  [key: string]: unknown;
}

/**
 * Ola 4 · N13: la validación de duplicados ya NO es fail-open. Sin org no hay
 * universo contra el cual comparar (el listado es fail-closed desde Ola 3 · P2)
 * y con el directorio de auth caído los correos son placeholders
 * UNRESOLVED_EMAIL: en ambos casos se aborta el alta en lugar de invitar a
 * ciegas.
 */
async function validarAltaUsuario(orgId: string | undefined, emailNormalizado: string): Promise<void> {
  if (!orgId) {
    throw new Error("No se pudo resolver la organización destino del alta. Reintenta o selecciona una organización.");
  }
  const existentes = await fetchUsuariosOrganizacion(orgId);
  if (directorioUsuariosFallo(existentes)) {
    throw new Error("No se pudo verificar el directorio de usuarios; reintenta en unos segundos.");
  }
  if (existentes.some((u) => u.email.toLowerCase() === emailNormalizado)) {
    // Sentry 8G: validación del usuario, no falla del ERP; no se reporta.
    throw new ReglaNegocioError(`Ya existe un usuario con el correo ${emailNormalizado} en esta organización.`);
  }
}

/** Re-verifica que la edge function sí insertó la membresía del nuevo usuario. */
async function verificarMembresia(nuevoId: string, orgId?: string): Promise<void> {
  let verify = supabase
    .from("organization_members")
    .select("user_id, role")
    .eq("user_id", nuevoId);
  if (orgId) verify = verify.eq("organization_id", orgId);
  const { data: membresia, error: verifyError } = await verify.maybeSingle();
  if (verifyError || !membresia) {
    throw new Error(
      "No se pudo completar el alta: el usuario no quedó asignado a la organización. Reintenta o contacta soporte.",
    );
  }
}

/**
 * Alta de usuario (Q-05, v13.339.0).
 *
 * - La organización destino se manda SIEMPRE a la edge function
 *   (`organization_id`), que inserta la membresía con el `app_role` exacto.
 * - Valida email duplicado antes de invocar.
 * - Re-verifica la membresía después del alta: si no existe, lanza error.
 */
export async function createUserViaEdgeFunction(
  params: CreateUserParams,
): Promise<CreateUserResponse> {
  const emailNormalizado = params.email.trim().toLowerCase();
  await validarAltaUsuario(params.orgId, emailNormalizado);

  const res = await invokeUserManagement({
    action: params.password ? "create" : "invite",
    email: emailNormalizado,
    password: params.password,
    role: params.role,
    organization_id: params.orgId,
    redirect_to: resetRedirectUrl(),
  });
  // El motivo real (p. ej. correo inválido) viaja en el cuerpo de la respuesta.
  if (res.error) throw await errorDeEdgeFunction(res.error, "No se pudo crear el usuario. Reintenta en unos minutos.");
  const body = res.data as CreateUserResponse;
  // Ola 13 · R4FE-01: una respuesta 2xx con `body.error` también pasa por la
  // capa de traducción es-MX; antes se mostraba crudo el texto en inglés.
  if (body?.error) throw new Error(traducirMensajeEdge(body.error));

  const nuevoId = body?.user?.id;
  if (!nuevoId) {
    throw new Error("No se pudo completar el alta: el servicio de identidad no devolvió el usuario.");
  }

  await verificarMembresia(nuevoId, params.orgId);

  await registrarActividad({
    modulo: "usuarios",
    accion: "Creó usuario",
    entidadId: nuevoId,
    entidadNombre: emailNormalizado,
    detalles: { role: params.role, orgId: params.orgId ?? null },
  });

  return body;
}
