/**
 * Handler `create`: alta de usuario por admin_org o super_admin global.
 * Extraído de `handlers.ts` para respetar Power-of-10.
 */
import { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import type { HandlerCtx, AdminAccess } from "./types.ts";
import { VALID_ROLES, ASSIGNABLE_BY_ORG_ADMIN } from "./types.ts";
import { esCorreoDuplicado, mensajeSeguro, MENSAJE_CORREO_NO_DISPONIBLE } from "./errores.ts";

/**
 * Ola 8 · B2 — Debe coincidir con `PASSWORD_MIN` de `src/lib/passwords/policy.ts`.
 * Deno no puede importar de `src/`, así que el valor se duplica aquí y el test
 * `passwordPolicyParidad.test.ts` verifica que ambos números no se separen.
 */
const PASSWORD_MIN = 10;



export function validateCreatePayload(body: { email?: string; password?: string }): string | null {
  if (!body.email || !body.password) return "Email y contraseña son requeridos";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email.trim())) return "Correo electrónico inválido";
  if (body.password.length < PASSWORD_MIN) return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`;
  return null;
}

/**
 * Resuelve la organización destino para el alta:
 * - super_admin global puede pasar `organization_id` para crear en cualquier org.
 * - admin_org siempre crea en su propia org (ignora payload).
 */
export async function resolveTargetOrgId(
  adminClient: SupabaseClient,
  admin: AdminAccess,
  orgIdPayload: string | undefined,
): Promise<{ targetOrgId: string | null } | { error: string }> {
  if (!admin.isGlobalAdmin || !orgIdPayload) {
    return { targetOrgId: admin.orgId };
  }
  const { data: orgRow, error: orgErr } = await adminClient
    .from("organizations").select("id").eq("id", orgIdPayload).maybeSingle();
  if (orgErr || !orgRow) return { error: "Organización destino no encontrada" };
  return { targetOrgId: orgRow.id as string };
}

/** Persiste el rol y, si aplica, la membresía; revierte la cuenta Auth ante fallo. */
export async function asignarRolYMembresia(
  ctx: HandlerCtx,
  userId: string,
  role: string,
  targetOrgId: string | null,
): Promise<Response | null> {
  const { cors, log, callerId, adminClient } = ctx;
  const { error: roleError } = await adminClient
    .from("user_roles")
    .upsert({ user_id: userId, role }, { onConflict: "user_id" });
  if (roleError) {
    await adminClient.auth.admin.deleteUser(userId);
    log.finish(500, "role_upsert_failed", {
      user_id: callerId,
      organization_id: targetOrgId,
      payload: { error: roleError.message },
    });
    return errorResponse(
      mensajeSeguro(roleError.message, "LC_USUARIO_ROL_FALLIDO: No se pudo asignar el rol; la cuenta creada fue revertida."),
      500,
      cors,
    );
  }
  if (!targetOrgId) return null;
  const { error: memberError } = await adminClient
    .from("organization_members")
    .insert({ user_id: userId, organization_id: targetOrgId, role });
  if (!memberError) return null;
  await adminClient.auth.admin.deleteUser(userId);
  log.finish(400, "member_insert_failed", {
    user_id: callerId,
    organization_id: targetOrgId,
    payload: { error: memberError.message },
  });
  return errorResponse(
    mensajeSeguro(
      memberError.message,
      "LC_USUARIO_MEMBRESIA_FALLIDA: No se pudo registrar la membresía; la cuenta creada fue revertida.",
    ),
    400,
    cors,
  );
}

export async function handleCreate(ctx: HandlerCtx, admin: AdminAccess): Promise<Response> {
  const { cors, log, callerId, adminClient, body } = ctx;
  if (!admin.isGlobalAdmin && !admin.orgId) {
    log.finish(403, "not_admin", { user_id: callerId });
    return errorResponse("Solo administradores pueden crear usuarios", 403, cors);
  }
  const validationError = validateCreatePayload(body as { email?: string; password?: string });
  if (validationError) {
    log.finish(400, "validation_failed", { user_id: callerId });
    return errorResponse(validationError, 400, cors);
  }
  const { email, password, role, organization_id: orgIdPayload } = body as {
    email: string; password: string; role?: string; organization_id?: string;
  };
  if (!role || !VALID_ROLES.some(permitido => permitido === role)) {
    log.finish(400, "invalid_role", { user_id: callerId, payload: { role } });
    return errorResponse(`Rol no soportado: ${role ?? "(vacío)"}`, 400, cors);
  }
  // Privilege escalation guard: un admin_org (no global) no puede asignar roles
  // con escalado a privilegios globales (admin/super_admin).
  if (!admin.isGlobalAdmin && !ASSIGNABLE_BY_ORG_ADMIN.has(role)) {
    log.finish(403, "role_not_assignable_by_org_admin", { user_id: callerId, payload: { role } });
    return errorResponse("No tienes permiso para asignar ese rol", 403, cors);
  }
  const selectedRole = role;

  const orgResolution = await resolveTargetOrgId(adminClient, admin, orgIdPayload);
  if ("error" in orgResolution) {
    log.finish(400, "invalid_organization_id", { user_id: callerId, payload: { organization_id: orgIdPayload } });
    return errorResponse(orgResolution.error, 400, cors);
  }
  const targetOrgId = orgResolution.targetOrgId;

  const { data: newUser, error: createError } = await adminClient.auth.admin.createUser({
    email, password, email_confirm: true,
    // Evita que el trigger handle_new_user_signup cree una organización fantasma:
    // el alta desde el panel asigna explícitamente la organización destino.
    user_metadata: { skip_auto_org: true },
  });
  if (createError) {
    // Q-05: mensaje claro para email duplicado (el proveedor devuelve textos variados).
    const dup = esCorreoDuplicado(createError.message);
    if (dup) {
      log.finish(409, "duplicate_email", { user_id: callerId, organization_id: targetOrgId });
      // R4EF-02: respuesta genérica — sin eco del correo ni confirmación de existencia.
      return errorResponse(MENSAJE_CORREO_NO_DISPONIBLE, 409, cors);
    }
    log.finish(400, "auth_create_failed", {
      user_id: callerId,
      organization_id: targetOrgId,
      payload: { error: createError.message },
    });
    // R4EF-01: nunca propagar el mensaje crudo de GoTrue al cliente.
    return errorResponse(mensajeSeguro(createError.message), 400, cors);
  }

  const persistError = await asignarRolYMembresia(ctx, newUser.user.id, selectedRole, targetOrgId);
  if (persistError) return persistError;

  log.finish(200, "user_created", {
    user_id: callerId,
    organization_id: targetOrgId,
    payload: { new_user_id: newUser.user.id, role: selectedRole },
  });
  return jsonResponse({ user: { id: newUser.user.id, email: newUser.user.email } }, 200, cors);
}
