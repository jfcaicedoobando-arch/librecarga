import { type Link, request, type SupabaseClient, SyncError } from "./client.ts";
import { type BridgeReadDiagnostics, BridgeReadRejection, isReadGuard, requireBridgeReadResult } from "./readDiagnostics.ts";

const indicators = ["cxc", "cxp", "banks", "revenue", "costs"];
type ClosingInput = { action: string; period?: string; page?: number; metric?: string };

function closingDate(value: unknown, cutoff: string, read: boolean) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\d$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value ||
      value < cutoff || value > today) {
    const message = "Selecciona una fecha válida entre el inicio de la vinculación y hoy.";
    if (read) throw new BridgeReadRejection(message, 422, "LC_BRIDGE_INVALID_PERIOD");
    throw new SyncError(message, 422);
  }
  return value;
}

const count = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
function validBalances(values: Record<string, unknown>) {
  return indicators.every(key => values?.[key] === null || Number.isFinite(values?.[key]));
}

function requireClosingResult<T>(result: { data: T; error: unknown }, read: boolean, diagnostics?: BridgeReadDiagnostics): T {
  if (read && isReadGuard(result.error, "Verifica la vinculación, el corte y la fecha de conciliación")) {
    throw new BridgeReadRejection("Actualiza la vinculación y vuelve a consultar la conciliación.", 409,
      "LC_BRIDGE_CLOSING_REVIEW_REQUIRED");
  }
  return requireBridgeReadResult(result, diagnostics);
}

async function originSummary(
  db: SupabaseClient, link: Link, period: string, read: boolean, diagnostics?: BridgeReadDiagnostics,
) {
  diagnostics?.enter("closing-summary");
  const data = requireClosingResult(await db.rpc("lp_closing_summary", { p_org: link.org, p_period: period }), read, diagnostics);
  if (!data || data.cutoff !== link.cutoff || !validBalances(data.expected) ||
    ![data.sources, data.covered, data.incomplete, data.unacknowledged].every(count) ||
    data.covered + data.incomplete + data.unacknowledged !== data.sources || !Number.isFinite(Date.parse(data.asOf))) {
    throw new SyncError("Actualiza el corte. No se pudo verificar la cobertura de LibreCarga.", 409);
  }
  // Ningún importe ni identificador del cuerpo de la petición decide el corte compartido.
  const { asOf, sources, covered, incomplete, unacknowledged } = data;
  const expected = Object.fromEntries(indicators.map(key => [key, data.expected[key]]));
  return { org: link.org, period, cutoff: link.cutoff, asOf, expected, sources, covered, incomplete, unacknowledged };
}

type Source = { kind: string; source: string };
type Match = Source & { amount: number | null; polizas: string[] };
function documents(rows: Source[], metric: string) {
  const types = metric === "revenue" ? ["sale", "sale_credit"] : ["purchase", "purchase_credit"];
  const unique = new Map<string, Source>();
  for (const { kind, source } of rows) {
    if (types.includes(kind) && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(source)) {
      unique.set(kind + ":" + source, { kind, source });
    }
  }
  return Array.from(unique.values());
}
async function sourceDetail(
  db: SupabaseClient, link: Link, { period, metric, page = 0 }: ClosingInput & { period: string }, send: typeof request,
  diagnostics?: BridgeReadDiagnostics,
) {
  if (!metric || ![...indicators, "missing"].includes(metric) || !count(page) || page > 100000) {
    throw new SyncError("Revisa el indicador y la página del auxiliar.", 422);
  }
  diagnostics?.enter("closing-detail");
  const detail = requireClosingResult(await db.rpc("lp_closing_detail", {
    p_org: link.org, p_period: period, p_metric: metric, p_page: page,
  }), true, diagnostics);
  if (!["revenue", "costs"].includes(metric) || !detail.rows.length) return detail;
  // Bancos y cartera son saldos netos. No se comparan con asientos individuales.
  const sources = documents(detail.rows, metric);
  if (!sources.length) return detail;
  diagnostics?.enter("destination");
  const result = await send(link, "reconciliation", { monthly: true, period, metric, sources });
  if (!Array.isArray(result.rows)) throw new SyncError("Actualiza el auxiliar de LibrePaq.", 409);
  const rows = detail.rows.map((line: Source) => {
    const same = result.rows.filter((r: Match) => r.kind === line.kind && r.source === line.source);
    return { ...line, ledger: same.length === 1 ? same[0] : null };
  });
  return { ...detail, rows };
}

function changed(a: Record<string, unknown>, b: Record<string, unknown>) {
  return ["covered", "incomplete", "unacknowledged", "sources"].some(k => a[k] !== b[k]);
}

function shareState(origin: Awaited<ReturnType<typeof originSummary>>, saved?: typeof origin & { stale: boolean }) {
  if (!saved) return { sharedAt: null, stale: false };
  const stale = saved.stale || changed(origin, saved) ||
    indicators.some(k => origin.expected[k] !== saved.expected?.[k]);
  return { sharedAt: saved.asOf, stale };
}

const canShare = (link: Link) => link.state === "active" && !link.suspended && !link.remote_suspended;

function validCoverage(data: Record<string, unknown>) {
  return ["pending", "blocked", "rejected", "approved", "linked"].every(key => count(data?.[key])) &&
    Array.isArray(data.unmapped) && data.unmapped.every(key => indicators.includes(key));
}

function legacyBalances(reply: Record<string, unknown>) {
  return validBalances(reply) && Object.keys(reply).length === indicators.length;
}

function verifyPeriod(reply: Record<string, unknown>, period: string, cutoff: string) {
  if (reply.period !== period || reply.cutoff !== cutoff || !validBalances(reply.actual as Record<string, unknown>) ||
    !validCoverage(reply.coverage as Record<string, unknown>) ||
    typeof reply.closed !== "boolean" || typeof reply.yearClosed !== "boolean") {
    throw new SyncError("LibrePaq no pudo confirmar este corte. Vuelve a consultar la conciliación.", 409);
  }
}

export async function closingRequest(
  db: SupabaseClient, link: Link, input: ClosingInput, send = request, diagnostics?: BridgeReadDiagnostics,
) {
  const read = input.action === "reconciliation" || input.action === "closing-detail";
  const period = closingDate(input.period, link.cutoff, read);
  if (input.action === "closing-detail") return sourceDetail(db, link, { ...input, period }, send, diagnostics);
  const share = input.action === "share-close";
  if (share && !canShare(link)) {
    throw new SyncError("La conexión debe estar activa para compartir el corte.", 409);
  }
  const origin = await originSummary(db, link, period, read, diagnostics);
  diagnostics?.enter("destination");
  const remote = await send(link, "reconciliation", { period, monthly: true, ...(share && { origin }) });
  // En despliegues escalonados la API anterior devuelve solo cinco saldos.
  // Conserva la consulta histórica sin habilitar compartir ni certificar cobertura.
  if (!share && legacyBalances(remote)) {
    return { actual: remote, expected: origin.expected, originPending: origin.unacknowledged };
  }
  verifyPeriod(remote, period, link.cutoff);
  if (share && Date.parse(remote.origin?.asOf) !== Date.parse(origin.asOf)) {
    throw new SyncError("No se confirmó el corte compartido. Actualiza los saldos antes de continuar.", 409);
  }
  const { actual, coverage, closed, yearClosed } = remote;
  return {
    actual, expected: origin.expected, originPending: origin.unacknowledged,
    closing: {
      sources: origin.sources, covered: origin.covered, incomplete: origin.incomplete,
      asOf: origin.asOf, cutoff: link.cutoff, coverage, closed, yearClosed,
      ...shareState(origin, remote.origin),
      canShare: canShare(link),
    },
  };
}

export async function reconcile(
  db: SupabaseClient, link: Link, input: ClosingInput & { org: string; monthly?: boolean }, diagnostics?: BridgeReadDiagnostics,
) {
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
