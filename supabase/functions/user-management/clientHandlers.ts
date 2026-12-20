/**
 * Handlers de invitación y listado de usuarios cliente.
 * Extraído de `handlers.ts` para mantener archivos < 250 líneas.
 */
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import { validarReinvitacionPortal } from "./reinvitacion.ts";
import { buscarUsuarioPorCorreo } from "./authUserLookup.ts";
import type { HandlerCtx, AdminAccess } from "./handlers.ts";
import { authorizeOrgRole } from "../_shared/auth.ts";
import { checkRateLimitCorreo, RL_INVITE } from "./inviteHandler.ts";
// Ola 14 · R5EF-01: mensaje seguro LC_* al cliente; crudo sólo al log.
import { mensajeSeguro } from "./errores.ts";

declare const Deno: { env: { get(key: string): string | undefined } };

const ALLOWED_REDIRECT_ORIGINS = new Set<string>([
  "https://librecarga.com",
  "https://www.librecarga.com",
  "https://elogistix.lovable.app",
  "https://id-preview--341dfc00-0308-4aba-9246-e4b2041e31f1.lovable.app",
]);

const ROLES_LIST_CLIENTS: readonly string[] = [
  "admin",
  "admin_org",
  "operador",
  "coordinador_logistico",
  "ejecutivo_pricing",
  "gerente_operaciones",
];

/**
 * Destino del enlace del correo de invitación o restablecimiento.
 *
 * El invitado NO tiene contraseña todavía: aterrizarlo en `/login` era un
 * callejón sin salida. `/reset-password` ya acepta la sesión efímera del enlace
 * y pide la contraseña; `origen=invitacion` sólo cambia el copy y el destino
 * final (portal/agente en vez de login).
 */
export function resolveRedirectTo(
  rawOrigin: string,
  kind: "invitacion" | "reset" = "invitacion",
): string {
  let parsedOrigin = "";
  try {
    const parsed = new URL(rawOrigin);
    if (parsed.origin && parsed.origin !== "null") parsedOrigin = parsed.origin;
  } catch {
    parsedOrigin = "";
  }
  const isLocalhost = /^http:\/\/localhost(:\d+)?$/.test(parsedOrigin);
  const safeOrigin = ALLOWED_REDIRECT_ORIGINS.has(parsedOrigin) || isLocalhost
    ? parsedOrigin
    : "https://librecarga.com";
  return kind === "reset"
    ? `${safeOrigin}/reset-password`
    : `${safeOrigin}/reset-password?origen=invitacion`;
}

function validateInviteInput(body: Record<string, unknown>): { email: string; cliente_id: string; organization_id: string } | string {
  const email = typeof body.email === "string" ? body.email : "";
  const cliente_id = typeof body.cliente_id === "string" ? body.cliente_id : "";
  const organization_id = typeof body.organization_id === "string" ? body.organization_id : "";
  if (!email || !cliente_id || !organization_id) {
    return "Faltan campos requeridos: email, cliente_id, organization_id";
  }
  return { email, cliente_id, organization_id };
}

async function ensureClienteEnOrg(
  adminClient: SupabaseClient,
  cliente_id: string,
  organization_id: string,
): Promise<boolean> {
  const { data: cliente, error } = await adminClient
    .from("clientes")
    .select("id, organization_id")
    .eq("id", cliente_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw error;
  return !!cliente && (cliente as { organization_id: string }).organization_id === organization_id;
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
    // R2-16: `skip_auto_org=true` evita que `handle_new_user_signup` cree una
    // organización fantasma y asigne el rol default `admin_org` a un usuario
    // de portal cliente. El rol correcto se fija en `ensureClienteRole`.
    data: { role: "cliente", skip_auto_org: true },
  });
  if (error || !data.user) {
    return { error: error?.message ?? "Error desconocido al invitar" };
  }
  return { userId: data.user.id, isNew: true };
}

async function ensureClienteRole(adminClient: SupabaseClient, userId: string): Promise<string | null> {
  // R2-16: forzar rol='cliente' aunque el trigger haya creado uno default.
  const { error } = await adminClient
    .from("user_roles")
    .upsert({ user_id: userId, role: "cliente" }, { onConflict: "user_id" });
  return error ? error.message : null;
}

export async function handleInviteClient(ctx: HandlerCtx, admin: AdminAccess): Promise<Response> {
  const { req, cors, log, callerId, adminClient, body } = ctx;
  if (!admin.isGlobalAdmin && !admin.orgId) {
    log.finish(403, "not_admin", { user_id: callerId });
    return errorResponse("Solo administradores", 403, cors);
  }

  const inputOrErr = validateInviteInput(body);
  if (typeof inputOrErr === "string") {
    log.finish(400, "missing_fields", { user_id: callerId });
    return errorResponse(inputOrErr, 400, cors);
  }
  const { email, cliente_id, organization_id } = inputOrErr;

  if (!admin.isGlobalAdmin && admin.orgId !== organization_id) {
    log.finish(403, "cross_org_invite_blocked", {
      user_id: callerId, organization_id: admin.orgId, payload: { target_org: organization_id },
    });
    return errorResponse("No autorizado para invitar usuarios a esa organización", 403, cors);
  }

  // B-1: bloquear toma de cuentas existentes que no sean de portal de esta org.
  const motivo = await validarReinvitacionPortal(adminClient, email, organization_id, "cliente");
  if (motivo) {
    log.finish(409, "cuenta_no_reinvitable", { user_id: callerId, organization_id });
    return errorResponse(motivo, 409, cors);
  }

  const clienteOk = await ensureClienteEnOrg(adminClient, cliente_id, organization_id);
  if (!clienteOk) {
    log.finish(400, "invalid_cliente", { user_id: callerId, organization_id, payload: { cliente_id } });
    return errorResponse("Cliente inválido para esa organización", 400, cors);
  }

  const rl = await checkRateLimitCorreo(
    ctx,
    `user-management:invite-client:${organization_id}`,
    RL_INVITE,
    "Demasiadas invitaciones de cliente seguidas. Espera un momento y vuelve a intentarlo.",
  );
  if (rl) return rl;

  const redirectTo = resolveRedirectTo(req.headers.get("origin") ?? "", "invitacion");
  const inviteResult = await inviteOrLinkUser(adminClient, email, redirectTo);
  if ("error" in inviteResult) {
    log.finish(500, "invite_email_failed", { organization_id, payload: { error: inviteResult.error } });
    return errorResponse(
      mensajeSeguro(inviteResult.error, "Error al invitar usuario. Intenta de nuevo; si persiste, contacta a soporte."),
      500,
      cors,
    );
  }
  const { userId, isNew } = inviteResult;

  const roleError = await ensureClienteRole(adminClient, userId);
  if (roleError) {
    log.finish(500, "role_upsert_failed", { organization_id, payload: { user_id: userId, error: roleError } });
    return errorResponse(
      mensajeSeguro(roleError, "LC_USUARIO_ROL_FALLIDO: No se pudo asignar el rol del cliente. Intenta de nuevo."),
      500,
      cors,
    );
  }

  const { error: linkError } = await adminClient
    .from("client_users")
    .upsert(
      { user_id: userId, cliente_id, organization_id },
      { onConflict: "user_id,cliente_id" },
    );
  if (linkError) {
    log.finish(500, "link_failed", { organization_id, payload: { user_id: userId, error: linkError.message } });
    return errorResponse(
      mensajeSeguro(
        linkError.message,
        "LC_USUARIO_VINCULO_CLIENTE_FALLIDO: No se pudo vincular el usuario cliente. Intenta de nuevo; si persiste, contacta a soporte.",
      ),
      500,
      cors,
    );
  }

  log.finish(200, "client_user_invited", {
    organization_id,
    payload: { user_id: userId, is_new: isNew, cliente_id },
  });
  return jsonResponse({ success: true, user_id: userId, is_new: isNew }, 200, cors);
}

export async function handleListClients(ctx: HandlerCtx): Promise<Response> {
  const { cors, log, callerId, adminClient, body } = ctx;
  const cliente_id = typeof body.cliente_id === "string" ? body.cliente_id : "";
  if (!cliente_id) {
    log.finish(400, "missing_fields", { user_id: callerId });
    return errorResponse("Falta cliente_id", 400, cors);
  }

  const { data: cliente, error: clienteErr } = await adminClient
    .from("clientes")
    .select("id, organization_id")
    .eq("id", cliente_id)
    .is("deleted_at", null)
    .maybeSingle();
  if (clienteErr) throw clienteErr;
  if (!cliente) {
    log.finish(404, "cliente_not_found", { user_id: callerId });
    return errorResponse("Cliente no encontrado", 404, cors);
  }
  const clienteOrgId = (cliente as { organization_id: string }).organization_id;

  const allowed = await authorizeOrgRole(adminClient, callerId, clienteOrgId, ROLES_LIST_CLIENTS);
  if (!allowed) {
    log.finish(403, "forbidden", { user_id: callerId, organization_id: clienteOrgId });
    return errorResponse("No autorizado", 403, cors);
  }

  const { data: links, error: linksErr } = await adminClient
    .from("client_users")
    .select("id, user_id, cliente_id, organization_id, created_at")
    .eq("cliente_id", cliente_id)
    .eq("organization_id", clienteOrgId);
  if (linksErr) throw linksErr;

  const listaLinks = links ?? [];
  const rows = [];
  const CHUNK_SIZE = 20;
  for (let i = 0; i < listaLinks.length; i += CHUNK_SIZE) {
    const chunk = listaLinks.slice(i, i + CHUNK_SIZE);
    const chunkRows = await Promise.all(
      chunk.map(async (l) => {
        const { data: u } = await adminClient.auth.admin.getUserById(l.user_id);
        return {
          id: l.id,
          user_id: l.user_id,
          cliente_id: l.cliente_id,
          organization_id: l.organization_id,
          created_at: l.created_at,
          email: u?.user?.email ?? "(desconocido)",
          last_sign_in_at: u?.user?.last_sign_in_at ?? null,
          email_confirmed_at: u?.user?.email_confirmed_at ?? null,
        };
      }),
    );
    rows.push(...chunkRows);
  }

  log.finish(200, "client_users_listed", {
    user_id: callerId,
    organization_id: clienteOrgId,
    payload: { count: rows.length, cliente_id },
  });
  return jsonResponse(rows, 200, cors);
}
