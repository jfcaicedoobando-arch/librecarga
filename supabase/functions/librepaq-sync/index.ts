import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { captureEdgeException, wrapEdgeHandler } from "../_shared/sentry.ts";
import { tomarCronLock, soltarCronLock } from "../_shared/cronLock.ts";
import { authenticate } from "../_shared/auth.ts";
import { customerAccess } from "./access.ts";
import { closingRequest } from "./closing.ts";
import { exceptionRequest, type ExceptionInput } from "./exceptions.ts";
import { assertHistoryMonth, historyRequest } from "./history.ts";
import { platformRequest } from "./platform.ts";
import { buildCors } from "../_shared/cors.ts";
import { timingSafeEqual } from "../_shared/timingSafe.ts";
import { connect, recoverConnection, fiscalRfc, type Link, request, requireResult, SyncError } from "./client.ts";
import { publishStatus } from "./monitor.ts";
import { synchronize, synchronizeAll } from "./delivery.ts";
import { checkStatementDestination } from "./preflight.ts";
import { statementRequest } from "./statements.ts";
import { bankPulse } from "./pulse.ts";
import { type BridgeReadDiagnostics, requireBridgeReadResult, startBridgeReadDiagnostics, syncErrorBody } from "./readDiagnostics.ts";

type Input = ExceptionInput & {
  action: string;
  org: string;
  code?: string;
  recoverReceipt?: boolean;
  cutoff?: string;
  month?: string;
  historyMonth?: string | null;
  period?: string;
  page?: number;
  historyPage?: number;
  batchOnly?: boolean;
  id?: string;
  metric?: string;
  cuenta?: string;
  desde?: string;
  hasta?: string;
  monthly?: boolean;
};
async function status(db: SupabaseClient, org: string, input: Input, canManage: boolean) {
  const start = (value?: number) => Number.isSafeInteger(value) && value! > 0 ? value! * 50 : 0;
  const offset = start(input.page);
  const historyOffset = start(input.historyPage);
  const connection = db.from("lp_connections")
    .select("company,rfc,cutoff,requested_cutoff,conciliacion_2027,state,suspended,remote_suspended,history_month")
    .eq("org", org).maybeSingle().then(requireResult);
  const rows = db.from("lp_outbox").select(
    "id,kind,source,status,version,attempts,reason,poliza_id,created_at,reference:payload->>reference,amount:payload->>amount,currency:payload->>currency,origin_state:payload->>state,origin_day:payload->>date,cancelled_on:payload->>cancelledOn,allocations:payload->allocations",
    { count: "exact" },
  ).eq("org", org);
  // Limitar antes de paginar para no perder los eventos del lote entre meses diferidos.
  const batch = input.batchOnly === true ? (await connection)?.history_month : null;
  if (batch) rows.eq("history_month", batch);
  const [link, queue, history] = await Promise.all([
    connection,
    rows.order("version", { ascending: false }).range(offset, offset + 49),
    db.from("lp_history").select("event_id,action,reason,actor,created_at", { count: "exact" }).eq("org", org)
      .order("id", { ascending: false }).range(historyOffset, historyOffset + 49),
  ]);
  return {
    link,
    batchOnly: !!batch,
    events: requireResult(queue),
    history: requireResult(history),
    total: queue.count,
    historyTotal: history.count,
    canManage,
  };
}
async function userRequest(req: Request, input: Input, diagnostics?: BridgeReadDiagnostics) {
  const { org, action } = input;
  const { userId, adminClient: db, anonClient } = await authenticate(req);
  if (action === "statement-check") return checkStatementDestination(db, anonClient, input);
  if (action === "statement") return statementRequest(db, anonClient, input);
  if (typeof action === "string" && action.startsWith("admin")) return platformRequest(db, userId, input);
  diagnostics?.enter("access");
  const canManage = await customerAccess(db, anonClient, userId, org, action, diagnostics);
  if (action === "status") return status(db, org, input, canManage);
  return customerRequest(db, org, action, input, userId, diagnostics);
}

async function customerRequest(
  db: SupabaseClient, org: string, action: string, input: Input, userId: string, diagnostics?: BridgeReadDiagnostics,
) {
  if (action === "connect") {
    const cutoff = input.cutoff ?? "";
    const result = input.recoverReceipt === true
      ? await recoverConnection(db, org, cutoff)
      : await connect(db, org, input.code ?? "", cutoff, userId);
    const current = await db.from("lp_connections").select("*").eq("org", org).maybeSingle();
    if (current.data?.state === "paused") await publishStatus(db, current.data);
    return result;
  }
  diagnostics?.enter("connection");
  const link: Link | null = requireBridgeReadResult(
    await db.from("lp_connections").select("*").eq("org", org).maybeSingle(),
    diagnostics,
  );
  if (["exceptions", "exception-action", "exception-history"].includes(action)) return exceptions(db, userId, input, link);
  if (["shipment", "sale", "purchase"].includes(action)) return inspectOrigin(db, input, link);
  if (!link || !link.company || link.state === "revoked") throw new SyncError("Vincula la empresa.", 409);
  if (link.state === "connecting") throw new SyncError("Completa primero la vinculación.", 409);
  return linkedRequest(db, input, link, userId, diagnostics);
}

async function exceptions(db: SupabaseClient, userId: string, input: Input, link: Link | null) {
  if (!link?.company || !["active", "paused"].includes(link.state)) {
    if (input.action === "exceptions") return { linked: false, rows: [], total: 0, owners: [] };
    throw new SyncError("La vinculación dejó de estar activa.", 409);
  }
  if (link.rfc !== await fiscalRfc(db, input.org)) throw new SyncError("Cambió el RFC de la empresa.", 409);
  return exceptionRequest(db, userId, input);
}

async function inspectOrigin(db: SupabaseClient, input: Input, link: Link | null) {
  if (!link?.company || !["active", "paused"].includes(link.state)) return { linked: false, events: [] };
  if (typeof input.id !== "string" || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(input.id)) {
    throw new SyncError("Identificador inválido.", 422);
  }
  if (link.rfc !== await fiscalRfc(db, input.org)) throw new SyncError("Cambió el RFC de la empresa.", 409);
  return requireResult(await db.rpc("lp_origin_inspection", {
    p_org: input.org, p_scope: input.action, p_id: input.id,
  }));
}

async function linkedRequest(
  db: SupabaseClient, input: Input, link: Link, userId: string, diagnostics?: BridgeReadDiagnostics,
) {
  const { org, action } = input;
  if (action === "revoke" && link.company) {
    try {
      await request(link, "connections/" + encodeURIComponent(link.company), undefined, "DELETE");
    } catch (error) {
      if (!(error instanceof SyncError && error.message === "LC_NOT_CONNECTED")) throw error;
    }
  } else if (!["pause", "sync"].includes(action)) {
    diagnostics?.enter("fiscal-identity");
    if (link.rfc !== await fiscalRfc(db, org)) throw new SyncError("Cambió el RFC de la empresa.", 409);
  }
  if (["revoke", "pause", "resume"].includes(action)) {
    if (action === "resume") assertHistoryMonth(link, input.historyMonth, input.cutoff);
    const state = action === "revoke" ? "revoked" : action === "resume" ? "active" : "paused";
    const updated = requireResult(
      await db.from("lp_connections").update({
        state,
        modified_by: userId,
        modified_at: new Date().toISOString(),
        ...(state === "revoked" ? { credential: null } : {}),
      }).eq("org", org).eq("state", link.state).eq("modified_at", link.modified_at).select("*").single(),
    );
    if (state !== "revoked") await publishStatus(db, updated);
    return { state };
  }
  if (["history-preview", "seed-month", "seed"].includes(action)) return historyRequest(db, link, input, userId, diagnostics);
  return movementRequest(db, input, link, diagnostics);
}

async function movementRequest(db: SupabaseClient, input: Input, link: Link, diagnostics?: BridgeReadDiagnostics) {
  const { org, action } = input;
  if (action === "catalogs") return request(link, "catalogs");
  if (action === "closing-detail" || action === "share-close") return closingRequest(db, link, input, undefined, diagnostics);
  if (action === "detail" && input.id) {
    const row = requireResult(
      await db.from("lp_outbox").select("kind,source,payload,poliza_id,status").eq("org", org).eq("id", input.id)
        .maybeSingle(),
    );
    if (!row) throw new SyncError("Movimiento inexistente.", 404);
    const item = row.payload ?? requireResult(
      await db.rpc("lp_source", {
        p_org: org,
        p_kind: row.kind,
        p_source: row.source,
        p_cutoff: link.cutoff,
      }),
    );
    return {
      ...Object.fromEntries(Object.entries(item).filter(([key]) => !key.startsWith("_") && key !== "xml")),
      kind: row.kind,
      source: row.source,
      status: row.status,
      polizaId: row.poliza_id,
    };
  }
  if (action === "sync") return synchronize(db, link);
  if (action === "retry" && input.id) return retry(db, org, input.id);
  if (action === "reconciliation") return reconcile(db, link, input, diagnostics);
  throw new SyncError("Acción inválida.", 400);
}

async function reconcile(db: SupabaseClient, link: Link, input: Input, diagnostics?: BridgeReadDiagnostics) {
  const { org, period, metric } = input;
  if (!metric && input.monthly === true) return closingRequest(db, link, input, undefined, diagnostics);
  if (!period || !/^\d{4}-\d\d-\d\d$/.test(period)) throw new SyncError("Acción inválida.", 400);
  if (metric === "origin") {
    const page = input.page ?? 0;
    if (!Number.isSafeInteger(page) || page < 0 || page > 100000) throw new SyncError("Página inválida.", 400);
    diagnostics?.enter("closing-detail");
    return requireBridgeReadResult(await db.rpc("lp_closing_origin", { p_org: org, p_period: period, p_page: page }), diagnostics).rows;
  }
  diagnostics?.enter("destination");
  if (metric) return request(link, "reconciliation", { period, metric, page: input.page });
  const actual = await request(link, "reconciliation", { period });
  diagnostics?.enter("closing-summary");
  const expected = requireBridgeReadResult(await db.rpc("lp_balances", { p_org: org, p_period: period }), diagnostics);
  const pending = requireBridgeReadResult(await db.rpc("lp_closing_origin", { p_org: org, p_period: period }), diagnostics);
  return { actual, expected, originPending: pending.count };
}

async function retry(db: SupabaseClient, org: string, id: string) {
  const row = requireResult(
    await db.from("lp_outbox").select("id,kind,source,status,reason").eq("org", org)
      .eq("id", id).in("status", ["failed", "blocked", "rejected", "retry"]).single(),
  );
  if (!row) throw new SyncError("Movimiento no disponible para reprocesar.", 409);
  if (row.reason === "LC_CFDI_REQUIRES_NEW_VERSION") {
    throw new SyncError("La compra tiene UUID. Prepara de nuevo el mes para cotejar el XML.", 409);
  }
  if (row.status === "failed" || row.status === "retry") {
    requireResult(
      await db.from("lp_outbox").update({ attempts: 0, status: "retry", next_attempt: new Date().toISOString() })
        .eq("id", row.id).eq("org", org).eq("status", row.status),
    );
  } else {
    requireResult(await db.rpc("lp_enqueue", { p_org: org, p_kind: row.kind, p_source: row.source }));
  }
  return { queued: true };
}
const NO_SESSION_AUTH = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
function cronDb() {
  return createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, NO_SESSION_AUTH);
}

async function runCronSync(req: Request, json: (body: unknown, status?: number) => Response) {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || !timingSafeEqual(secret, req.headers.get("X-Cron-Secret") ?? "")) {
    return json({ error: "Acceso denegado." }, 401);
  }
  const db = cronDb();
  const lock = await tomarCronLock(db, "librepaq-sync", 3600);
  if (lock === "ocupado") return json({ ok: true, skipped: "locked" }, 200);
  try {
    const summary = await synchronizeAll(db);
    return json(summary, summary.failed > 0 ? 502 : 200);
  } finally {
    if (lock === "tomado") await soltarCronLock(db, "librepaq-sync");
  }
}

Deno.serve(wrapEdgeHandler("librepaq-sync", async (req: Request) => {
  const headers = buildCors(req);
  const json = (body: unknown, status = 200) =>
    Response.json(body, { status, headers: { ...headers, "Cache-Control": "no-store" } });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "POST" }, 405);
  let diagnostics: BridgeReadDiagnostics | undefined;
  try {
    const input = await req.json().catch(() => null);
    if (!input?.action) return json({ error: "Solicitud inválida." }, 400);
    if (input.action === "bank-pulse") return await bankPulse(req.headers, cronDb, json);
    diagnostics = startBridgeReadDiagnostics(input.action);
    if (input.action !== "cron") return json(await userRequest(req, input, diagnostics));
    return await runCronSync(req, json);
  } catch (error) {
    const status = error instanceof SyncError ? error.status
      : error instanceof Error && error.message.startsWith("401:") ? 401 : 503;
    if (status >= 500) {
      // No enviar documentos, credenciales, respuestas de la contraparte ni identificadores fiscales.
      await captureEdgeException(new Error("Fallo de sincronización con LibrePaq"), {
        fn: "librepaq-sync", status_code: status, extra: diagnostics?.context(),
      });
    }
    if (error instanceof SyncError) return json(syncErrorBody(error), status);
    return json(
      { error: status === 401 ? "Inicia sesión." : "Integración temporalmente no disponible." },
      status,
    );
  }
}));
