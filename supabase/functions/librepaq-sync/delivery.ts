import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { type CatalogCounts, probe, publishStatus, record, recordFailure, refreshAlerts } from "./monitor.ts";
import { processStatements } from "./statements.ts";
import { type Link, request, requireResult, SyncError } from "./client.ts";
import type { BridgeEvent, SourceData, SourceKind } from "./contract.ts";
import { snapshotPdf, sourceForDelivery } from "./sources.ts";
import { isPurchase } from "./purchaseAttachment.ts";
import type { DocumentFields } from "./documentContract.ts";
import { checkDocumentReceiver } from "./documentCapabilities.ts";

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

async function send(db: SupabaseClient, link: Link, row: Row, data: SourceData & DocumentFields, pdf?: Blob) {
  if (row.payload && isPurchase(row.kind) && data.state === "active" && data.foreign && (data.support || data.uuid)) {
    const ack = await lookup(link, row.id);
    if (ack) return ack;
    // La identidad de un reintento está congelada. Si contiene un UUID no
    // se puede reenviar como PDF ni cambiar el payload a XML en esa versión.
    if (data.uuid) throw new SyncError("LC_CFDI_REQUIRES_NEW_VERSION", 409);
    if (!data.support) throw new SyncError("LC_PDF_ORIGINAL_CHANGED", 409);
    const original = await snapshotPdf(db, link.org, row, link.cutoff, data.support);
    if (!original) throw new SyncError("LC_PDF_ORIGINAL_CHANGED", 409);
    pdf = original;
  }
  // Una suspensión puede llegar mientras se prepara el documento o se recupera su PDF.
  if (data.costCoverage != null) await checkDocumentReceiver(link, "costCoverage");
  const live = requireResult(
    await db.from("lp_connections").select("org").eq("org", link.org).eq("state", "active")
      .eq("revision", link.revision).eq("suspended", false).eq("remote_suspended", false).maybeSingle(),
  );
  if (!live) throw new SyncError("LC_PAUSED", 409);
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
export function deliver(db: SupabaseClient, link: Link, row: Row): Promise<boolean | null> {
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
    if (error instanceof SyncError && ["LC_SUSPENDED", "LC_PAUSED"].includes(error.message)) {
      // Conserva la instantánea, la identidad y el presupuesto de reintentos.
      requireResult(
        await update({
          status: "retry",
          attempts: Math.max(0, row.attempts - 1),
          next_attempt: new Date().toISOString(),
          reason: error.message,
        }),
      );
      if (error.message === "LC_SUSPENDED") await record(db, link, { remote_suspended: true });
      return null;
    }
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
async function exchange(db: SupabaseClient, link: Link) {
  let cursor = link.cursor_seq;
  for (let page = 0; page < 5; page++) {
    const changes = await request(link, "changes?since=" + cursor);
    if (!changes.length) break;
    requireResult(await db.rpc("lp_ack", { p_org: link.org, p_changes: changes }));
    cursor = changes.at(-1).seq;
    if (changes.length < 250) break;
  }
  const rows: Row[] = requireResult(await db.rpc("lp_claim", { p_org: link.org }));
  let delivered = 0, failed = 0, interrupted = false;
  for (let i = 0; i < rows.length; i += 5) {
    const batch = await Promise.all(rows.slice(i, i + 5).map((row) => deliver(db, link, row)));
    delivered += batch.filter(Boolean).length;
    failed += batch.filter((ok) => ok === false).length;
    if (batch.includes(null)) interrupted = true;
  }
  return { delivered, failed, interrupted };
}

async function recordDelivery(
  db: SupabaseClient,
  link: Link,
  result: { delivered: number; failed: number },
  bankCatalog?: CatalogCounts,
) {
  const counts = requireResult(await db.rpc("lp_technical_counts", { p_org: link.org }));
  const updated = await record(db, link, {
    error_code: counts.failed > 0 ? "LC_DELIVERY_FAILED" : null,
    ...(result.delivered > 0 && !result.failed && !counts.failed
      ? { last_success_at: new Date().toISOString() }
      : {}),
  });
  // El primer contacto autoriza el envío. Publicar los conteos del lote ya confirmado.
  if (updated && (result.delivered || result.failed)) {
    await publishStatus(db, updated, bankCatalog);
  }
  return {
    delivered: result.delivered,
    failed: result.failed,
    ...(counts.failed > 0 ? { outstanding: counts.failed } : {}),
  };
}

export async function synchronize(db: SupabaseClient, initial: Link, scheduled = false, bankCatalog?: CatalogCounts) {
  try {
    const link = await probe(db, initial, bankCatalog);
    if (link.state !== "active" || link.suspended || link.remote_suspended) {
      if (scheduled) return { delivered: 0, failed: 0 };
      throw new SyncError("La sincronización está pausada o suspendida.", 409);
    }
    const result = await exchange(db, link).catch((error) => recordFailure(db, link, error));
    if (result.interrupted) {
      if (scheduled) return result;
      throw new SyncError("La integración cambió durante el envío. La cola se conserva.", 409);
    }
    return await recordDelivery(db, link, result, bankCatalog);
  } finally {
    if (!scheduled) await refreshAlerts(db, initial.org);
  }
}

async function synchronizeConnections(db: SupabaseClient) {
  const bankCatalog = { accepted: 0, failed: 0 };
  const rows: Link[] =
    requireResult(await db.from("lp_connections").select("*").in("state", ["active", "paused"]).order("org")) ?? [];
  const CONCURRENCY = 5;
  let failed = 0;
  for (let i = 0; i < rows.length; i += CONCURRENCY) {
    const batch = rows.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(batch.map((link) => synchronize(db, link, true, bankCatalog)));
    failed += results.filter((r) =>
      r.status === "rejected" || r.value.failed || ("outstanding" in r.value && r.value.outstanding)
    ).length;
  }
  await refreshAlerts(db, null);
  return { companies: rows.length, failed, bankCatalog };
}

// Sólo el cron autenticado recibe conteos por intento. El estado HTTP conserva el criterio contable.
export async function synchronizeAll(db: SupabaseClient) {
  // El candado cubre ambas tareas incluso si una falla antes de terminar la otra.
  const [summary, statements] = await Promise.allSettled([synchronizeConnections(db), processStatements(db)]);
  if (summary.status === "rejected") throw summary.reason;
  if (statements.status === "rejected") throw statements.reason;
  return { ...summary.value, bankStatements: statements.value };
}
