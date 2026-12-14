import type { SupabaseClient } from "npm:@supabase/supabase-js@2.119.2";
import { fiscalRfc, type Link, request, requireResult, SyncError } from "./client.ts";
import type { BridgeEvent, SourceData, SourceKind } from "./contract.ts";
import { snapshotPdf, sourceForDelivery } from "./sources.ts";
import { isPurchase } from "./purchaseAttachment.ts";

interface Row {
  id: string;
  kind: SourceKind;
  source: string;
  version: number;
  attempts: number;
  payload: SourceData | null;
}
function postEvent(link: Link, event: BridgeEvent, pdf?: Blob) {
  if (!pdf) return request(link, "events", event);
  const form = new FormData();
  form.set("event", JSON.stringify(event));
  form.set(
    "pdf",
    pdf.type === "application/pdf" ? pdf : pdf.slice(0, pdf.size, "application/pdf"),
    "original.pdf",
  );
  return request(link, "events", form);
}

async function lookup(link: Link, id: string) {
  try {
    return await request(link, "events/" + encodeURIComponent(id));
  } catch (error) {
    if (error instanceof SyncError && error.status === 404) return null;
    throw error;
  }
}

async function send(db: SupabaseClient, link: Link, row: Row, data: SourceData, pdf?: Blob) {
  if (row.payload && isPurchase(row.kind) && data.state === "active" && data.foreign && data.support) {
    const ack = await lookup(link, row.id);
    if (ack) return ack;
    const original = await snapshotPdf(db, link.org, row, link.cutoff, data.support);
    if (!original) throw new SyncError("LC_PDF_ORIGINAL_CHANGED", 409);
    pdf = original;
  }
  return await postEvent(link, {
    id: row.id,
    org: link.org,
    recoveryId: link.recovery_id ?? undefined,
    source: row.source,
    kind: row.kind,
    version: row.version,
    data,
  }, pdf);
}

// Mantiene un único archivo de hasta 10 MiB en vuelo por instancia de Edge,
// incluso cuando varias empresas sincronizan al mismo tiempo.
let pendingPurchase: Promise<unknown> = Promise.resolve();
export function deliver(db: SupabaseClient, link: Link, row: Row): Promise<boolean> {
  if (!isPurchase(row.kind)) return deliverRow(db, link, row);
  const task = pendingPurchase.then(() => deliverRow(db, link, row));
  pendingPurchase = task.catch(() => undefined);
  return task;
}
async function deliverRow(db: SupabaseClient, link: Link, row: Row) {
  const update = (change: Record<string, unknown>) =>
    db.from("lp_outbox").update(change)
      .eq("id", row.id).eq("org", link.org).eq("attempts", row.attempts).eq("status", "sending");
  try {
    const prepared = row.payload
      ? { data: row.payload, pdf: undefined }
      : await sourceForDelivery(db, link.org, row.kind, row.source, link.cutoff);
    if (!row.payload) requireResult(await update({ payload: prepared.data }).select("id").single());
    const ack = await send(db, link, row, prepared.data, prepared.pdf);
    if (
      ack.id !== row.id ||
      !["pending", "blocked", "approved", "rejected", "linked", "superseded"].includes(ack.status)
    ) {
      throw new SyncError("LC_ACK_INVALID");
    }
    requireResult(await update({ status: ack.status, reason: ack.reason, poliza_id: ack.poliza_id }));
    return true;
  } catch (error) {
    const stop = row.attempts >= 8 ||
      (error instanceof SyncError && [400, 409, 413, 422].includes(error.status));
    const delay = Math.min(3600, 30 * 2 ** Math.min(row.attempts, 7));
    requireResult(
      await update({
        status: stop ? "failed" : "retry",
        reason: error instanceof SyncError ? error.message : "LC_SOURCE_OR_NETWORK",
        next_attempt: new Date(Date.now() + delay * 1000).toISOString(),
      }),
    );
    return false;
  }
}
export async function synchronize(db: SupabaseClient, link: Link) {
  if (link.state !== "active") throw new SyncError("La sincronización está pausada.", 409);
  if (link.rfc !== await fiscalRfc(db, link.org)) {
    throw new SyncError("Cambió el RFC fiscal. Revisa la vinculación.", 409);
  }
  let cursor = link.cursor_seq;
  for (let page = 0; page < 5; page++) {
    const changes = await request(link, "changes?since=" + cursor).catch(async (error: unknown) => {
      // La empresa revocó la integración en LibrePaq. No acceder a la cola
      // ni borrar una credencial renovada en paralelo con esta consulta.
      if (error instanceof SyncError && error.status === 403 && error.message === "LC_NOT_CONNECTED") {
        requireResult(
          await db.from("lp_connections").update({
            state: "revoked",
            credential: null,
            // La baja proviene de LibrePaq. No heredar la identidad del último editor local.
            modified_by: null,
            modified_at: new Date().toISOString(),
          }).eq("org", link.org).eq("state", "active").eq("modified_at", link.modified_at),
        );
        throw new SyncError("LibrePaq revocó la conexión. Vuelve a vincular la empresa.", 409);
      }
      throw error;
    });
    if (!changes.length) break;
    requireResult(await db.rpc("lp_ack", { p_org: link.org, p_changes: changes }));
    cursor = changes.at(-1).seq;
    if (changes.length < 250) break;
  }
  const rows: Row[] = requireResult(await db.rpc("lp_claim", { p_org: link.org }));
  let delivered = 0;
  for (let i = 0; i < rows.length; i += 5) {
    const batch = await Promise.all(rows.slice(i, i + 5).map((row) => deliver(db, link, row)));
    delivered += batch.filter(Boolean).length;
  }
  return { delivered, failed: rows.length - delivered };
}
export async function synchronizeAll(db: SupabaseClient) {
  const rows: Link[] =
    requireResult(await db.from("lp_connections").select("*").eq("state", "active").order("org")) ?? [];
  const results = await Promise.allSettled(rows.map((link) => synchronize(db, link)));
  return {
    companies: rows.length,
    failed: results.filter((r) => r.status === "rejected" || r.value.failed).length,
  };
}
