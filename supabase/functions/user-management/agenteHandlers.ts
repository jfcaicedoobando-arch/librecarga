/**
 * Handlers de invitación y listado de usuarios del Portal del Agente de Carga.
 * Espejo de `clientHandlers.ts` (portal cliente) adaptado a la tabla `agente_users`
 * y al rol `agente_carga`.
 */
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import { validarReinvitacionPortal } from "./reinvitacion.ts";
import { buscarUsuarioPorCorreo } from "./authUserLookup.ts";
import type { HandlerCtx, AdminAccess } from "./handlers.ts";
import { resolveRedirectTo } from "./clientHandlers.ts";
import { checkRateLimitCorreo, RL_INVITE } from "./inviteHandler.ts";
// Ola 14 · R5EF-01: mismo catálogo LC_* que inviteHandler.ts (R4EF-01); el
// detalle crudo se conserva en log.finish(..., payload.error), no al cliente.
import { mensajeSeguro } from "./errores.ts";

declare const Deno: { env: { get(key: string): string | undefined } };

const PASSWORD_MIN = 10;

function validateInviteAgente(body: Record<string, unknown>):
  | { email: string; agente_id: string; organization_id: string; mode: "email" | "password"; password?: string }
  | string {
  const email = typeof body.email === "string" ? body.email.trim() : "";
  const agente_id = typeof body.agente_id === "string" ? body.agente_id : "";
  const organization_id = typeof body.organization_id === "string" ? body.organization_id : "";
  const rawMode = typeof body.mode === "string" ? body.mode : "email";
  const mode: "email" | "password" = rawMode === "password" ? "password" : "email";
  const password = typeof body.password === "string" ? body.password : undefined;
  if (!email || !agente_id || !organization_id) {
    return "Faltan campos requeridos: email, agente_id, organization_id";
  }
  if (mode === "password") {
    if (!password || password.length < PASSWORD_MIN) {
      return `La contraseña debe tener al menos ${PASSWORD_MIN} caracteres`;
    }
  }
  return { email, agente_id, organization_id, mode, password };
}

async function ensureAgenteEnOrg(
  adminClient: SupabaseClient,
  agente_id: string,
  organization_id: string,
): Promise<boolean> {
  const { data: a } = await adminClient
    .from("costeo_agentes")
    .select("id, organization_id")
    .eq("id", agente_id)
    .maybeSingle();
  return !!a && (a as { organization_id: string }).organization_id === organization_id;
}

async function inviteOrLinkUser(
  adminClient: SupabaseClient,
  email: string,
  redirectTo: string,
): Promise<{ userId: string; isNew: boolean } | { error: string }> {
  const existing = await buscarUsuarioPorCorreo(adminClient, email);

  if (existing) {
    const anon = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
    );
    const { error: resetError } = await anon.auth.resetPasswordForEmail(email, { redirectTo });
    if (resetError) return { error: resetError.message };
    return { userId: (existing as { id: string }).id, isNew: false };
  }

  const { data, error } = await adminClient.auth.admin.inviteUserByEmail(email, {
    redirectTo,
    data: { role: "agente_carga", skip_auto_org: true },
  });
  if (error || !data.user) {
    return { error: error?.message ?? "Error desconocido al invitar" };
  }
  return { userId: data.user.id, isNew: true };
}

/**
 * Modo "password": el admin asigna la contraseña directamente (útil cuando el
 * email no llega — agentes en China). Si el usuario existe, le reescribe la
 * contraseña; si no, crea la cuenta ya confirmada para que pueda entrar al toque.
 * La contraseña jamás se loggea ni se devuelve en la respuesta.
 */
async function createOrResetUserWithPassword(
  adminClient: SupabaseClient,
  email: string,
  password: string,
): Promise<{ userId: string; isNew: boolean } | { error: string }> {
  const existing = await buscarUsuarioPorCorreo(adminClient, email);

  if (existing) {
    const userId = (existing as { id: string }).id;
    const { error } = await adminClient.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
    });
    if (error) return { error: error.message };
    return { userId, isNew: false };
  }

  const { data, error } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    // R2-16: `skip_auto_org=true` evita que `handle_new_user_signup` cree
    // una organización fantasma para el agente de portal externo.
    user_metadata: { role: "agente_carga", skip_auto_org: true },
  });
  if (error || !data.user) {
    return { error: error?.message ?? "Error al crear usuario" };
  }
  return { userId: data.user.id, isNew: true };
}

async function ensureAgenteRole(adminClient: SupabaseClient, userId: string): Promise<string | null> {
  const { error } = await adminClient
    .from("user_roles")
    .upsert({ user_id: userId, role: "agente_carga" }, { onConflict: "user_id" });
  return error ? error.message : null;
}

type InviteInput = {
  email: string;
  agente_id: string;
  organization_id: string;
  mode: "email" | "password";
  password?: string;
};

type InviteResult = { userId: string; isNew: boolean } | { error: string };

async function executeInvitePath(
  adminClient: SupabaseClient,
  originHeader: string,
  input: InviteInput,
): Promise<InviteResult> {
  if (input.mode === "password") {
    if (!input.password) return { error: "Falta la contraseña del agente" };
    return await createOrResetUserWithPassword(adminClient, input.email, input.password);
  }
  // Mismo destino que el portal cliente: el invitado crea su contraseña antes
  // de entrar (`/reset-password?origen=invitacion`).
  const redirectTo = resolveRedirectTo(originHeader);
  return await inviteOrLinkUser(adminClient, input.email, redirectTo);
}

async function registrarBitacoraPassword(
  adminClient: SupabaseClient,
  callerId: string,
  ctx: { organization_id: string; agente_id: string; email: string; userId: string; isNew: boolean },
): Promise<void> {
  const { data: userRow, error } = await adminClient.auth.admin.getUserById(callerId);
  if (error) throw error;
  const accion = ctx.isNew
    ? "Agente: cuenta creada con contraseña"
    : "Agente: contraseña reasignada por admin";
  await adminClient.from("bitacora_actividad").insert({
    organization_id: ctx.organization_id,
    usuario_id: callerId,
    usuario_email: userRow.user?.email ?? "",
    modulo: "usuarios",
    accion,
    entidad_id: ctx.agente_id,
    entidad_nombre: ctx.email,
    detalles: { user_id: ctx.userId, mode: "password" },
  });
}

async function validarPrecondicionesAgente(
  ctx: HandlerCtx,
  input: InviteInput,
): Promise<Response | null> {
  const { cors, log, callerId, adminClient } = ctx;
  const { agente_id, organization_id } = input;
  const ok = await ensureAgenteEnOrg(adminClient, agente_id, organization_id);
  if (!ok) {
    log.finish(400, "invalid_agente", { user_id: callerId, organization_id, payload: { agente_id } });
    return errorResponse("Agente inválido para esa organización", 400, cors);
  }
  return null;
}

function verificarCrossOrgAgente(ctx: HandlerCtx, admin: AdminAccess, organization_id: string): Response | null {
  if (admin.isGlobalAdmin || admin.orgId === organization_id) return null;
  ctx.log.finish(403, "cross_org_invite_blocked", {
    user_id: ctx.callerId, organization_id: admin.orgId, payload: { target_org: organization_id },
  });
  return errorResponse("No autorizado para invitar agentes de esa organización", 403, ctx.cors);
}

export async function handleInviteAgente(ctx: HandlerCtx, admin: AdminAccess): Promise<Response> {
  const { req, cors, log, callerId, adminClient, body } = ctx;
  if (!admin.isGlobalAdmin && !admin.orgId) {
    log.finish(403, "not_admin", { user_id: callerId });
    return errorResponse("Solo administradores", 403, cors);
  }
  const inputOrErr = validateInviteAgente(body);
  if (typeof inputOrErr === "string") {
    log.finish(400, "missing_fields", { user_id: callerId });
    return errorResponse(inputOrErr, 400, cors);
  }
  const { email, agente_id, organization_id, mode, password } = inputOrErr;
  const isPasswordMode = mode === "password";

  const crossOrgErr = verificarCrossOrgAgente(ctx, admin, organization_id);
  if (crossOrgErr) return crossOrgErr;
  // B-1: bloquear toma de cuentas existentes que no sean de portal de esta org.
  const motivo = await validarReinvitacionPortal(adminClient, email, organization_id, "agente_carga");
  if (motivo) {
    log.finish(409, "cuenta_no_reinvitable", { user_id: callerId, organization_id });
    return errorResponse(motivo, 409, cors);
  }
  const bloqueo = await validarPrecondicionesAgente(ctx, inputOrErr);
  if (bloqueo) return bloqueo;

  const rl = await checkRateLimitCorreo(
    ctx,
    `user-management:invite-agente:${organization_id}`,
    RL_INVITE,
    "Demasiadas invitaciones de agente seguidas. Espera un momento y vuelve a intentarlo.",
  );
  if (rl) return rl;

  const originHeader = req.headers.get("origin") ?? "";
  const inviteResult = await executeInvitePath(adminClient, originHeader, { email, agente_id, organization_id, mode, password });

  if ("error" in inviteResult) {
    const reason = isPasswordMode ? "create_with_password_failed" : "invite_email_failed";
    const errPrefix = isPasswordMode ? "Error al crear cuenta del agente" : "Error al invitar agente";
    log.finish(500, reason, { organization_id, payload: { error: inviteResult.error } });
    return errorResponse(
      mensajeSeguro(inviteResult.error, `${errPrefix}. Intenta de nuevo; si persiste, contacta a soporte.`),
      500,
      cors,
    );
  }
  const { userId, isNew } = inviteResult;

  const roleError = await ensureAgenteRole(adminClient, userId);
  if (roleError) {
    log.finish(500, "role_upsert_failed", { organization_id, payload: { user_id: userId, error: roleError } });
    return errorResponse(
      mensajeSeguro(roleError, "LC_USUARIO_ROL_FALLIDO: No se pudo asignar el rol del agente. Intenta de nuevo."),
      500,
      cors,
    );
  }

  const { error: linkError } = await adminClient
    .from("agente_users")
    .upsert(
      { user_id: userId, agente_id, organization_id },
      { onConflict: "user_id,agente_id" },
    );
  if (linkError) {
    log.finish(500, "link_failed", { organization_id, payload: { user_id: userId, error: linkError.message } });
    return errorResponse(
      mensajeSeguro(
        linkError.message,
        "LC_USUARIO_VINCULO_AGENTE_FALLIDO: No se pudo vincular el agente. Intenta de nuevo; si persiste, contacta a soporte.",
      ),
      500,
      cors,
    );
  }

  if (isPasswordMode) {
    await registrarBitacoraPassword(adminClient, callerId, { organization_id, agente_id, email, userId, isNew });
  }

  const finishReason = isPasswordMode ? "agente_user_created_with_password" : "agente_user_invited";
  log.finish(200, finishReason, {
    organization_id,
    payload: { user_id: userId, is_new: isNew, agente_id, mode },
  });
  return jsonResponse({ success: true, user_id: userId, is_new: isNew, mode_used: mode }, 200, cors);
}

export { handleListAgentes } from "./agenteListHandler.ts";

