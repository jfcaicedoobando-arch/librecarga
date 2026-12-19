/**
 * Guardas de `parse-csf` (N-01, auditoría R2 · drenaje de cuota IA).
 *
 * Antes la función sólo validaba JWT + membresía en cualquier organización:
 * cualquier sesión (incluida la cuenta demo) podía subir PDFs en bucle contra
 * Gemini con la llave del servidor.
 *
 * Portado de `parse-invoice-pdf/guardas.ts`: membresía de org + rol con
 * permiso de alta fiscal (la CSF se parsea al dar de alta clientes y
 * proveedores) + rate limit persistente por usuario y por org vía RPC
 * `check_ratelimit` (fail-CLOSED, patrón R4EF-03).
 */
import { errorResponse, jsonResponse } from "../_shared/response.ts";
import { authorizeOrgRole, ROLES_ALTA_FISCAL, type AuthContext } from "../_shared/auth.ts";
import type { createLogger } from "../_shared/logger.ts";
import { captureEdgeException } from "../_shared/sentry.ts";
import { esUuid } from "../_shared/uuid.ts";

type Log = ReturnType<typeof createLogger>;
type Cors = Record<string, string>;

export const RL_USUARIO = { windowSeconds: 3600, max: 20 } as const;
export const RL_ORG = { windowSeconds: 3600, max: 100 } as const;

/** Rate limit fail-CLOSED vía RPC `check_ratelimit`. */
async function checkRateLimitIa(
  auth: AuthContext,
  cors: Cors,
  log: Log,
  llave: string,
  tope: { windowSeconds: number; max: number },
): Promise<Response | null> {
  const { data: rl, error: rlErr } = await auth.adminClient.rpc("check_ratelimit", {
    p_key: llave,
    p_window_seconds: tope.windowSeconds,
    p_max: tope.max,
  });
  if (rlErr) {
    await captureEdgeException(new Error(`check_ratelimit failed: ${rlErr.message}`), {
      fn: "parse-csf",
      status_code: 503,
      extra: { llave },
    });
    log.finish(503, "rate_limit_unavailable", { user_id: auth.userId });
    return errorResponse("rate_limit_unavailable", 503, cors);
  }
  const rlResult = rl as { ok?: boolean; retry_after?: number } | null;
  if (rlResult?.ok === false) {
    log.finish(429, "rate_limited", { user_id: auth.userId, payload: { llave } });
    return jsonResponse(
      { error: "Demasiadas solicitudes de parseo con IA. Intenta más tarde." },
      429,
      { ...cors, "Retry-After": String(rlResult.retry_after ?? tope.windowSeconds) },
    );
  }
  return null;
}

/**
 * Exige membresía de org (o `super_admin`) + rol de alta fiscal y aplica los
 * topes de uso. Devuelve `null` si puede continuar, o la Response de rechazo
 * (400/403/429/503).
 */
export async function autorizarYLimitar(
  auth: AuthContext,
  cors: Cors,
  log: Log,
  orgHeader?: string,
): Promise<Response | null> {
  let orgId: string | null = null;
  let esSuperAdmin = false;

  if (orgHeader) {
    if (!esUuid(orgHeader)) {
      log.finish(400, "invalid_organization", { user_id: auth.userId });
      return errorResponse("organization_id inválido", 400, cors);
    }
    orgId = orgHeader;
  } else {
    const { data: superRole, error: superErr } = await auth.adminClient
      .from("user_roles")
      .select("role")
      .eq("user_id", auth.userId)
      .eq("role", "super_admin")
      .maybeSingle();
    if (superErr) {
      log.finish(503, "auth_db_unavailable", { user_id: auth.userId });
      return errorResponse("No pudimos verificar tus permisos en este momento.", 503, cors);
    }
    esSuperAdmin = !!superRole;
    if (!esSuperAdmin) {
      const { data: membership, error: memErr } = await auth.adminClient
        .from("organization_members")
        .select("organization_id")
        .eq("user_id", auth.userId)
        .limit(1)
        .maybeSingle();
      if (memErr) {
        log.finish(503, "auth_db_unavailable", { user_id: auth.userId });
        return errorResponse("No pudimos verificar tus permisos en este momento.", 503, cors);
      }
      orgId = (membership as { organization_id?: string } | null)?.organization_id ?? null;
    }
  }

  if (!esSuperAdmin) {
    if (!orgId) {
      log.finish(403, "no_membership", { user_id: auth.userId });
      return errorResponse("Tu usuario no pertenece a ninguna organización", 403, cors);
    }
    const okRol = await authorizeOrgRole(auth.adminClient, auth.userId, orgId, ROLES_ALTA_FISCAL);
    if (!okRol) {
      log.finish(403, "forbidden_role", { user_id: auth.userId, organization_id: orgId });
      return errorResponse("Requiere un rol con permiso de alta de clientes/proveedores", 403, cors);
    }
  }

  const rlUser = await checkRateLimitIa(
    auth, cors, log, `parse-csf:user:${auth.userId}`, RL_USUARIO,
  );
  if (rlUser) return rlUser;
  if (!orgId) return null;
  return await checkRateLimitIa(auth, cors, log, `parse-csf:org:${orgId}`, RL_ORG);
}
