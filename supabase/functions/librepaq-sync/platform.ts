import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { isPlatformAdmin } from "./access.ts";
import { type Link, requireResult, SyncError } from "./client.ts";
import { probe, refreshAlerts, safeCode } from "./monitor.ts";

export interface PlatformInput {
  action: string;
  org?: string;
  revision?: number;
  requestId?: string;
  reason?: string;
  page?: number;
  search?: string;
  filter?: string;
}

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const actions = ["adminSuspend", "adminResume", "adminRetry", "adminDiagnose"];
const filters = ["all", "active", "paused", "suspended", "error", "revoked", "connecting"];
const invalid = () => new SyncError("Revisa los datos de la solicitud.", 400);

async function query(db: SupabaseClient, fn: string, args: Record<string, unknown>) {
  const reply = await db.rpc(fn, args);
  if (reply.error?.message === "LP_FORBIDDEN") throw new SyncError("Se requiere acceso de plataforma.", 403);
  if (reply.error?.message === "LP_NOT_FOUND") throw new SyncError("No se encontró la vinculación.", 404);
  if (reply.error?.message === "LP_CONFLICT" || reply.error?.code === "23505") {
    throw new SyncError("El estado cambió. Actualiza la integración antes de volver a intentarlo.", 409);
  }
  return requireResult(reply);
}

function directory(db: SupabaseClient, user: string, input: PlatformInput) {
  const { action, org } = input;
  const { page = 0, search = "", filter = "all" } = input;
  if (
    !Number.isSafeInteger(page) || page < 0 || page > 100000 || typeof search !== "string" ||
    search.length > 120 || !filters.includes(filter)
  ) throw invalid();
  return query(db, "lp_admin_read", {
    p_actor: user,
    p_org: action === "adminDetail" ? org : null,
    p_filter: filter,
    p_search: action === "adminDetail" ? "" : search.trim(),
    p_page: page,
  });
}

function parameters(user: string, input: PlatformInput) {
  const { action, org } = input;
  const { reason, revision, requestId } = input;
  if (
    !actions.includes(action) || typeof reason !== "string" || reason.trim().length < 5 || reason.length > 240 ||
    typeof requestId !== "string" || !uuid.test(requestId) || !Number.isSafeInteger(revision) || !revision || revision < 1
  ) throw invalid();
  return {
    p_actor: user,
    p_org: org,
    p_action: action,
    p_revision: revision,
    p_request: requestId,
    p_reason: reason.trim(),
  };
}

export async function platformRequest(db: SupabaseClient, user: string, input: PlatformInput) {
  if (!await isPlatformAdmin(db, user)) throw new SyncError("Se requiere acceso de plataforma.", 403);
  const { org, action } = input;
  if (action !== "adminList" && (typeof org !== "string" || !uuid.test(org))) throw invalid();
  if (action === "adminList" || action === "adminDetail") return directory(db, user, input);
  const args = parameters(user, input);
  const result = await query(db, "lp_admin_action", args);
  const revision = args.p_revision;
  if (result.duplicate || action === "adminRetry") return result;
  // Ya quedó asentada la acción local. Una caída remota no puede revertir la suspensión.
  const link: Link | null = requireResult(
    await db.from("lp_connections").select("*").eq("org", org).in("state", ["paused", "active"])
      .eq("revision", action === "adminDiagnose" ? revision : revision + 1).maybeSingle(),
  );
  if (!link) return { ...result, diagnosis: "LC_STATE_CHANGED" };
  try {
    await probe(db, link);
    return { ...result, diagnosis: "OK" };
  } catch (error) {
    return { ...result, diagnosis: safeCode(error) };
  } finally {
    await refreshAlerts(db, link.org);
  }
}
