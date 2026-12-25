import { fiscalRfc, type Link, request, requireResult, type SupabaseClient, SyncError } from "./client.ts";
import { maskedAccounts } from "./statements.ts";

type Selection = { cuenta?: string; desde?: string; hasta?: string };
type Bank = { id: string; organization_id: string; banco: string; numero_cuenta: string; moneda: string };
const day = (d?: string): d is string => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d) &&
  Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;

function validate(input: Selection) {
  const { cuenta, desde, hasta } = input;
  if (typeof cuenta !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(cuenta) ||
    !day(desde) || !day(hasta) || desde > hasta || Date.parse(hasta) - Date.parse(desde) > 92 * 86400000) {
    throw new SyncError("LC_PDF_PERIODO", 422);
  }
  return { cuenta, desde, hasta };
}

async function connected(db: SupabaseClient, org: string, desde: string) {
  const link: Link | null = requireResult(await db.from("lp_connections").select("*").eq("org", org).maybeSingle());
  if (!link || link.conciliacion_2027 !== true || link.org !== org || !link.company || !link.credential ||
    !["paused", "active"].includes(link.state) || link.suspended !== false || link.remote_suspended !== false ||
    !day(link.cutoff) || link.cutoff > desde || await fiscalRfc(db, org) !== link.rfc) return null;
  return link;
}

// Sólo se transmiten los datos enmascarados derivados de la cuenta autorizada.
export async function checkStatementDestination(db: SupabaseClient, client: SupabaseClient, input: Selection) {
  const { cuenta, desde, hasta } = validate(input);
  // El RPC del usuario verifica rol de tesorería, piloto y empresa activa antes de consultar el enlace.
  const rows = await client.rpc("banco_estado_pdf", {
    p_cuenta: cuenta, p_accion: "listar", p_datos: { desde, hasta },
  });
  if (rows.error || !Array.isArray(rows.data)) throw new SyncError("LC_BANCO_PERMISO", 403);
  if (rows.data.some((r: { status: string }) => r.status !== "withdrawn")) return { ready: false, code: "overlap" };
  const row: Bank | null = requireResult(await db.from("cuentas_bancarias")
    .select("id,organization_id,banco,numero_cuenta,moneda").eq("id", cuenta)
    .eq("activa", true).is("deleted_at", null).maybeSingle());
  const account = row && maskedAccounts([row])[0];
  if (!row || !account || account.bankId !== cuenta) return { ready: false, code: "account" };
  const org = row.organization_id;
  const link = await connected(db, org, desde);
  if (!link) return { ready: false, code: "link" };
  const result = await checkRemote(link, account, desde, hasta);
  if (!result.ready) return result;
  const current = await connected(db, org, desde);
  if (!current || current.company !== link.company || current.credential !== link.credential ||
    current.revision !== link.revision || current.cutoff !== link.cutoff || current.rfc !== link.rfc) {
    return { ready: false, code: "link" };
  }
  return result;
}

async function checkRemote(link: Link, account: ReturnType<typeof maskedAccounts>[number], desde: string, hasta: string) {
  const { org } = link;
  const { bankId: cuenta, currency } = account;
  try {
    const reply = await request(link, "bank-preflight", { org, ...account, from: desde, to: hasta });
    if (reply?.ready === true && reply.company === link.company && reply.org === org &&
      reply.bankId === cuenta && reply.currency === currency && reply.from === desde && reply.to === hasta) {
      if (reply.documentOnly !== true) return { ready: false, code: "upgrade" };
      return { ready: true, documentOnly: true, cuenta, desde, hasta };
    }
  } catch (e) {
    if (e instanceof SyncError) {
      if (e.message === "LC_BANK_LOCKED") return { ready: false, code: "locked" };
      if (e.message === "LC_BANK_OVERLAP") return { ready: false, code: "overlap" };
      if (["LC_BANK_ACCOUNT", "LC_BANK_CATALOG"].includes(e.message)) return { ready: false, code: "account" };
    }
  }
  return { ready: false, code: "link" };
}
