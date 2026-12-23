import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { fiscalRfc, type Link, request, requireResult, SyncError } from "./client.ts";

import { publishAccounts } from "./statements.ts";

export type CatalogCounts = { accepted: number; failed: number };

interface RemoteStatus {
  bankCatalog?: boolean;
  suspended: boolean;
  pending: number;
  blocked: number;
  rejected: number;
}

function validStatus(value: RemoteStatus | null): value is RemoteStatus {
  return !!value && typeof value.suspended === "boolean" &&
    [value.pending, value.blocked, value.rejected].every((n) => Number.isSafeInteger(n) && n >= 0 && n <= 2147483647);
}

export function safeCode(error: unknown) {
  if (error instanceof SyncError && ["LC_RFC_CHANGED", "LC_STATUS_INVALID"].includes(error.message)) {
    return error.message;
  }
  return "LC_UNAVAILABLE";
}

// Las respuestas atrasadas no deben invalidar una revinculación ni una suspensión más reciente.
export async function record(
  db: SupabaseClient,
  link: Link,
  values: Record<string, unknown>,
): Promise<Link | null> {
  return requireResult(
    await db.from("lp_connections").update(values)
      .eq("org", link.org).eq("revision", link.revision).eq("modified_at", link.modified_at)
      .select("*").maybeSingle(),
  );
}

type DisconnectPolicy = "revoke" | "report";
export async function recordFailure(
  db: SupabaseClient, link: Link, error: unknown, disconnect: DisconnectPolicy = "revoke",
): Promise<never> {
  if (disconnect === "revoke" && error instanceof SyncError && error.status === 403 && error.message === "LC_NOT_CONNECTED") {
    await record(db, link, {
      state: "revoked",
      credential: null,
      modified_by: null,
      modified_at: new Date().toISOString(),
    });
    throw new SyncError("LibrePaq revocó la conexión. Vuelve a vincular la empresa.", 409);
  }
  await record(db, link, { error_code: safeCode(error) });
  throw error;
}

// El latido funciona aun con la sincronización pausada. No consume cambios, ni toma eventos de la cola.
export async function probe(
  db: SupabaseClient, link: Link, bankCatalog?: CatalogCounts, disconnect: DisconnectPolicy = "revoke",
): Promise<Link> {
  if (!await record(db, link, { last_attempt_at: new Date().toISOString() })) {
    throw new SyncError("El estado cambió. Actualiza la vinculación.", 409);
  }
  try {
    const rfc = await fiscalRfc(db, link.org).catch((error) => {
      if (error instanceof SyncError && error.status === 422) throw new SyncError("LC_RFC_CHANGED", 409);
      throw error;
    });
    if (link.rfc !== rfc) throw new SyncError("LC_RFC_CHANGED", 409);
    const counts = requireResult(await db.rpc("lp_technical_counts", { p_org: link.org }));
    const status = await request(link, "status", {
      org: link.org,
      paused: link.state === "paused",
      suspended: !!link.suspended,
      queued: counts.queued,
      failed: counts.failed,
      lastSuccessAt: link.last_success_at ?? null,
    });
    if (!validStatus(status)) throw new SyncError("LC_STATUS_INVALID");
    const result = await record(db, link, {
      last_contact_at: new Date().toISOString(),
      remote_suspended: status.suspended,
      remote_pending: status.pending,
      remote_blocked: status.blocked,
      remote_rejected: status.rejected,
      error_code: counts.failed > 0 ? "LC_DELIVERY_FAILED" : null,
    });
    if (!result) throw new SyncError("La vinculación cambió durante la consulta.", 409);
    if (status.bankCatalog === true) {
      // La entrega de sugerencias es independiente del intercambio de asientos.
      try {
        const accepted = await publishAccounts(db, result);
        if (accepted && bankCatalog) bankCatalog.accepted++;
      } catch {
        if (bankCatalog) bankCatalog.failed++;
      }
    }
    return result;
  } catch (error) {
    return recordFailure(db, link, error, disconnect);
  }
}

export async function refreshAlerts(db: SupabaseClient, org: string | null) {
  requireResult(await db.rpc("lp_refresh_alerts", { p_org: org }));
}

/** La operación ya quedó confirmada. Un fallo del aviso no debe repetirla. */
export async function publishStatus(db: SupabaseClient, link: Link, bankCatalog?: CatalogCounts) {
  try {
    await probe(db, link, bankCatalog);
  } catch {
    // probe registra el fallo técnico. El siguiente ciclo volverá a consultar al receptor.
  }
}
