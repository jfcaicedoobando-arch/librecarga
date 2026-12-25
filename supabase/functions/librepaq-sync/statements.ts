import { fiscalRfc, type Link, request, requireResult, type SupabaseClient, SyncError } from "./client.ts";
import { pdfSupport } from "./pdf.ts";
import { checkDocumentReceiver } from "./documentCapabilities.ts";

type Package = {
  statement: {
    id: string;
    org: string;
    version: number;
    support: string;
    status: string;
    from: string;
    lines?: Array<{ settlementDate?: string }>;
  };
  lease: string;
  company: string;
  rfc: string;
  binding: string;
  file: string | null;
};
type Sender = (link: Link, path: string, body: unknown) => Promise<unknown>;
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

async function binding(key: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
}

async function verifyDestination(job: Package, link: Link) {
  const s = job.statement;
  if (
    link.conciliacion_2027 !== true || !["paused", "active"].includes(link.state) || link.suspended !== false ||
    link.remote_suspended !== false || !link.credential || !link.company || link.company !== job.company ||
    link.org !== s.org || link.rfc !== job.rfc || link.cutoff > s.from || await binding(link.credential) !== job.binding
  ) throw new SyncError("LC_SUSPENDED", 409);
}

export async function sendVersion(job: Package, link: Link, send: Sender = request) {
  await verifyDestination(job, link);
  const s = job.statement;
  let body: Package["statement"] | FormData = s;
  if (s.version === 1) {
    if (!job.file) throw new SyncError("LC_INVALID_STATEMENT", 422);
    const file = new Blob([Uint8Array.from(atob(job.file), (v) => v.charCodeAt(0))], { type: "application/pdf" });
    if (await pdfSupport(file) !== s.support) throw new SyncError("LC_INVALID_STATEMENT", 422);
    body = new FormData();
    body.set("statement", JSON.stringify(s));
    body.set("file", file, "estado.pdf");
  }
  const receipt = await send(link, "bank-statements", body);
  return verifyReceipt(s, receipt);
}

function verifyReceipt(s: Package["statement"], receipt: unknown) {
  if (
    !receipt || typeof receipt !== "object" ||
    !("id" in receipt) || receipt.id !== s.id || !("version" in receipt) || receipt.version !== s.version ||
    !("status" in receipt) || receipt.status !== s.status || !("support" in receipt) || receipt.support !== s.support ||
    !("receivedAt" in receipt) || typeof receipt.receivedAt !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(receipt.receivedAt) ||
    !Number.isFinite(Date.parse(receipt.receivedAt))
  ) throw new SyncError("LC_BANK_RECEIPT", 409);
  return receipt.receivedAt;
}

export function samePause(current: Link | null, initial: Link) {
  return current?.org === initial.org && current.revision === initial.revision &&
    current.state === "paused" && current.conciliacion_2027 === true && current.suspended === false &&
    current.remote_suspended === false && current.company === initial.company && current.rfc === initial.rfc &&
    current.credential === initial.credential && current.cutoff === initial.cutoff;
}

async function deliveryLink(db: SupabaseClient, org: string, pulse?: Link): Promise<Link> {
  const link: Link | null = requireResult(await db.from("lp_connections").select("*").eq("org", org).single());
  if (!link || (pulse && !samePause(link, pulse))) throw new SyncError("LC_SUSPENDED", 409);
  return link;
}

type CheckAccess = (s: Package["statement"]) => Promise<void>;
async function deliver(db: SupabaseClient, job: Package, pulse?: Link, checkAccess?: CheckAccess) {
  const s = job.statement;
  let received: string | null = null, reason: string | null = null;
  try {
    const link = await deliveryLink(db, s.org, pulse);
    if (await fiscalRfc(db, s.org) !== job.rfc) throw new SyncError("LC_SUSPENDED", 409);
    await verifyDestination(job, link);
    await checkDocumentReceiver(link, s.lines?.some(line => line.settlementDate) ? "bankSettlementDate" : "bankStatements");
    // La autorización puede cambiar durante la consulta de capacidades y el cálculo de la huella.
    // Repetir el preflight de alta aquí confundiría un acuse perdido con un PDF solapado.
    received = await sendVersion(job, link, async (_, path, body) => {
      await checkAccess?.(s);
      const current = await deliveryLink(db, s.org, pulse);
      if (current.revision !== link.revision || current.cutoff !== link.cutoff ||
        await fiscalRfc(db, s.org) !== job.rfc) throw new SyncError("LC_SUSPENDED", 409);
      await verifyDestination(job, current);
      return request(current, path, body);
    });
  } catch (error) {
    reason = error instanceof SyncError && /^LC_[A-Z_]{1,48}$/.test(error.message) ? error.message : "LC_UNAVAILABLE";
  }
  return requireResult(await db.rpc("lp_bank_ack", {
    p_id: s.id, p_lease: job.lease, p_version: s.version, p_received: received, p_error: reason,
  })) === true && !reason;
}

// La cola contable mantiene sus propios límites, estados y reintentos.
export async function processStatements(db: SupabaseClient, id: string | null = null, pulse?: Link, checkAccess?: CheckAccess) {
  if (pulse && !id) throw new SyncError("LC_SUSPENDED", 409);
  const totals = { accepted: 0, failed: 0 };
  for (let i = 0; i < 4; i++) {
    const job: Package | null = requireResult(await db.rpc("lp_bank_next", { p_id: id }));
    if (!job) break;
    if ((pulse && job.statement.org !== pulse.org) || (id && job.statement.id !== id)) throw new SyncError("LC_SUSPENDED", 409);
    if (await deliver(db, job, pulse, checkAccess)) totals.accepted++;
    else {
      totals.failed++;
      if (id) break;
    }
  }
  return totals;
}

export async function statementRequest(
  db: SupabaseClient,
  client: SupabaseClient,
  input: { id?: string; cuenta?: string },
) {
  const { id, cuenta } = input;
  if (typeof id !== "string" || !uuid.test(id) || typeof cuenta !== "string" || !uuid.test(cuenta)) {
    throw new SyncError("Selecciona la cuenta y el estado.", 422);
  }
  async function lookup() {
    const { data, error } = await client.rpc("banco_estado_pdf", {
      p_cuenta: cuenta, p_accion: "detalle", p_datos: { id },
    });
    if (error || data?.id !== id) throw new SyncError("Revisa la empresa y el acceso a tesorería.", 403);
    return data;
  }
  await lookup();
  await processStatements(db, id, undefined, async (s) => {
    const current = await lookup();
    if (s.support !== current.support || s.version > current.version ||
      (current.status === "withdrawn" && s.status !== "withdrawn")) throw new SyncError("LC_SUSPENDED", 409);
  });
  return await lookup();
}

type Bank = { id: string; banco: string; numero_cuenta: string | null; moneda: string };
export function maskedAccounts(rows: Bank[]) {
  return rows.flatMap((row) => {
    const bank = /\bBBVA\b/i.test(row.banco) ? "BBVA" : /\bBASE\b/i.test(row.banco) ? "BASE" : null;
    const last4 = row.numero_cuenta?.replace(/\D/g, "").slice(-4);
    if (!bank || last4?.length !== 4 || !["MXN", "USD"].includes(row.moneda)) return [];
    return [{ bankId: row.id, bank, last4, currency: row.moneda }];
  });
}

export async function publishAccounts(db: SupabaseClient, link: Link) {
  if (!link.conciliacion_2027 || link.suspended || link.remote_suspended || !["paused", "active"].includes(link.state)) {
    return;
  }
  const rows: Bank[] | null = requireResult(
    await db.from("cuentas_bancarias").select("id,banco,numero_cuenta,moneda")
      .eq("organization_id", link.org).eq("activa", true).is("deleted_at", null).order("id").limit(101),
  );
  if (!rows || rows.length > 100) throw new SyncError("LC_BANK_ACCOUNT", 422);
  const receipt = await request(link, "bank-accounts", { org: link.org, accounts: maskedAccounts(rows) });
  if (receipt?.accepted !== true) throw new SyncError("LC_BANK_RECEIPT", 409);
  return true;
}
