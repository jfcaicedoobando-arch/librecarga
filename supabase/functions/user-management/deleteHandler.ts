/**
 * Handler `delete`: baja de usuario con guardas anti privilege-escalation.
 * Extraído de `handlers.ts` para respetar Power-of-10.
 */
import { jsonResponse, errorResponse } from "../_shared/response.ts";
import type { HandlerCtx, AdminAccess } from "./types.ts";
import { mensajeSeguro } from "./errores.ts";
import { esUuid } from "../_shared/uuid.ts";

const TABLAS_MEMBRESIA_ORG = [
  "organization_members",
  "client_users",
  "agente_users",
  "crm_brokers",
] as const;

export async function tieneVinculosOtrasOrgs(
  adminClient: HandlerCtx["adminClient"],
  userId: string,
  orgId: string,
): Promise<boolean> {
  const results = await Promise.all(
    TABLAS_MEMBRESIA_ORG.map((table) =>
      adminClient.from(table).select("organization_id").eq("user_id", userId),
    ),
  );
  for (const res of results) {
    if (res.error) throw res.error;
  }
  return results.some((res) =>
    (res.data ?? []).some(
      (row: { organization_id: string | null }) =>
        Boolean(row.organization_id) && row.organization_id !== orgId,
    ),
  );
}

function validarDestinoBaja(ctx: HandlerCtx): { user_id: string } | { error: Response } {
  const { cors, log, callerId, body } = ctx;
  const user_id = typeof body.user_id === "string" ? body.user_id : "";
  if (!user_id) {
    log.finish(400, "missing_user_id", { user_id: callerId });
    return { error: errorResponse("user_id es requerido", 400, cors) };
  }
  if (!esUuid(user_id)) {
    log.finish(400, "validation_failed", { user_id: callerId });
    return { error: errorResponse("user_id debe ser un UUID válido", 400, cors) };
  }
  return { user_id };
}

async function limpiarRegistrosBaja(
  ctx: HandlerCtx,
  admin: AdminAccess,
  userId: string,
): Promise<Response | null> {
  const { cors, log, callerId, adminClient } = ctx;
  const [memberRes, roleRes, clientRes, agenteRes] = await Promise.all([
    adminClient.from("organization_members").delete().eq("user_id", userId),
    adminClient.from("user_roles").delete().eq("user_id", userId),
    adminClient.from("client_users").delete().eq("user_id", userId),
    adminClient.from("agente_users").delete().eq("user_id", userId),
  ]);
  const errores = [memberRes.error, roleRes.error, clientRes.error, agenteRes.error];
  const primerError = errores.find(Boolean);
  if (!primerError) return null;
  log.finish(500, "post_delete_cleanup_failed", {
    user_id: callerId,
    organization_id: admin.orgId ?? null,
    payload: {
      target_user_id: userId,
      member_error: memberRes.error?.message,
      role_error: roleRes.error?.message,
      client_error: clientRes.error?.message,
      agente_error: agenteRes.error?.message,
    },
  });
  return errorResponse(
    mensajeSeguro(
      primerError.message,
      "LC_USUARIO_BAJA_FALLIDA: La cuenta se eliminó pero falló la limpieza de membresía o rol.",
    ),
    500,
    cors,
  );
}

async function verificarAlcanceBajaOrg(
  ctx: HandlerCtx,
  admin: AdminAccess,
  userId: string,
): Promise<Response | null> {
  const { cors, log, callerId, adminClient } = ctx;
  try {
    const [memberRes, clientRes, agenteRes] = await Promise.all([
      adminClient
        .from("organization_members")
        .select("id")
        .eq("user_id", userId)
        .eq("organization_id", admin.orgId!)
        .maybeSingle(),
      adminClient
        .from("client_users")
        .select("id")
        .eq("user_id", userId)
        .eq("organization_id", admin.orgId!)
        .limit(1),
      adminClient
        .from("agente_users")
        .select("id")
        .eq("user_id", userId)
        .eq("organization_id", admin.orgId!)
        .limit(1),
    ]);
    if (memberRes.error) throw memberRes.error;
    if (clientRes.error) throw clientRes.error;
    if (agenteRes.error) throw agenteRes.error;
    const perteneceOrg =
      Boolean(memberRes.data) ||
      (clientRes.data ?? []).length > 0 ||
      (agenteRes.data ?? []).length > 0;
    if (!perteneceOrg) {
      log.finish(403, "cross_org_delete_blocked", {
        user_id: callerId,
        organization_id: admin.orgId,
        payload: { target_user_id: userId },
      });
      return errorResponse("El usuario no pertenece a tu organización", 403, cors);
    }
    const { data: targetRoles, error: rolesError } = await adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", userId);
    if (rolesError) throw rolesError;
    if ((targetRoles ?? []).some((r: { role: string }) => r.role === "super_admin")) {
      log.finish(403, "privesc_blocked_super_admin", {
        user_id: callerId,
        organization_id: admin.orgId,
        payload: { target_user_id: userId },
      });
      return errorResponse("No tienes permiso para eliminar a un super administrador", 403, cors);
    }
    if (await tieneVinculosOtrasOrgs(adminClient, userId, admin.orgId!)) {
      log.finish(403, "multi_org_delete_blocked", {
        user_id: callerId,
        organization_id: admin.orgId,
        payload: { target_user_id: userId },
      });
      return errorResponse("El usuario pertenece a otra organización y no puede eliminarse globalmente", 403, cors);
    }
  } catch (error) {
    log.finish(500, "target_roles_lookup_failed", {
      user_id: callerId,
      organization_id: admin.orgId,
      payload: { target_user_id: userId, error: error instanceof Error ? error.message : error },
    });
    return errorResponse(mensajeSeguro(null), 500, cors);
  }
  return null;
}

export async function handleDelete(ctx: HandlerCtx, admin: AdminAccess): Promise<Response> {
  const { cors, log, callerId, adminClient } = ctx;
  if (!admin.isGlobalAdmin && !admin.orgId) {
    log.finish(403, "not_admin", { user_id: callerId });
    return errorResponse("Solo administradores pueden eliminar usuarios", 403, cors);
  }
  const destino = validarDestinoBaja(ctx);
  if ("error" in destino) return destino.error;
  const { user_id } = destino;
  if (user_id.toLowerCase() === callerId.toLowerCase()) {
    log.finish(400, "self_delete_blocked", { user_id: callerId });
    return errorResponse("No puedes eliminar tu propia cuenta", 400, cors);
  }
  if (!admin.isGlobalAdmin && admin.orgId) {
    const denegado = await verificarAlcanceBajaOrg(ctx, admin, user_id);
    if (denegado) return denegado;
  }

  // ni organization_members ni user_roles tienen FK a auth.users (baseline.sql):
  // eliminar primero en Auth evita dejar al usuario sin membresía/rol si deleteUser falla.
  const { error: deleteError } = await adminClient.auth.admin.deleteUser(user_id);
  if (deleteError) {
    log.finish(400, "auth_delete_failed", {
      user_id: callerId,
      payload: { target_user_id: user_id, error: deleteError.message },
    });
    return errorResponse(
      mensajeSeguro(
        deleteError.message,
        "LC_USUARIO_BAJA_FALLIDA: No se pudo eliminar la cuenta en el proveedor de identidad.",
      ),
      400,
      cors,
    );
  }
  const cleanupError = await limpiarRegistrosBaja(ctx, admin, user_id);
  if (cleanupError) return cleanupError;

  log.finish(200, "user_deleted", {
    user_id: callerId,
    organization_id: admin.orgId ?? null,
    payload: { target_user_id: user_id },
  });
  return jsonResponse({ success: true }, 200, cors);
}
