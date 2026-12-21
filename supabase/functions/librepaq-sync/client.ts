import type { SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
export type { SupabaseClient };

export interface Link {
  org: string;
  company: string | null;
  rfc: string;
  cutoff: string;
  history_month?: string | null;
  requested_cutoff?: string | null;
  credential: string;
  modified_at: string;
  state: string;
  revision: number;
  suspended: boolean;
  remote_suspended: boolean;
  last_success_at?: string | null;
  cursor_seq: number;
  recovery_id?: string | null;
}
export class SyncError extends Error {
  constructor(message: string, readonly status = 503) {
    super(message);
  }
}
export function requireResult<T>(result: { data: T; error: unknown }): T {
  if (result.error) throw new SyncError("No se pudo consultar la integración.");
  return result.data;
}
function apiBase(link: Link): string {
  const base = Deno.env.get("LIBREPAQ_URL");
  if (!base || !link.credential) throw new SyncError("Configura la conexión con LibrePaq.");
  const target = new URL(base);
  const local = target.protocol === "http:" &&
    (target.host === "pc-lp-gateway:8000" || ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname));
  if (
    (!local && target.protocol !== "https:") || target.username || target.password || target.search ||
    target.hash
  ) {
    throw new SyncError("Revisa la URL HTTPS de LibrePaq.", 422);
  }
  return base.replace(/\/$/, "") + "/v1/";
}
export async function request(link: Link, path: string, body?: unknown, method = body ? "POST" : "GET") {
  const response = await fetch(apiBase(link) + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers: body instanceof FormData
      ? { Authorization: "Bearer " + link.credential }
      : { Authorization: "Bearer " + link.credential, "Content-Type": "application/json" },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    const code = /^LC_[A-Z_]+$/.test(result?.error) ? result.error : "LC_UNAVAILABLE";
    throw new SyncError(code, response.ok ? 503 : response.status);
  }
  return result;
}
export async function fiscalRfc(db: SupabaseClient, org: string) {
  const config = requireResult(
    await db.from("configuracion").select("valor,organizations!inner(activo)")
      .eq("organization_id", org).eq("categoria", "empresa").eq("clave", "rfc")
      .eq("organizations.activo", true).maybeSingle(),
  );
  const rfc = String(config?.valor ?? "").trim().toUpperCase();
  if (!/^[A-ZÑ&]{3,4}\d{6}[0-9A-Z]{3}$/.test(rfc)) {
    throw new SyncError("Revisa el RFC fiscal de la empresa.", 422);
  }
  return rfc;
}
export async function connect(db: SupabaseClient, org: string, code: string, cutoff: string, actor: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(cutoff) || !Number.isFinite(Date.parse(cutoff)) ||
    new Date(cutoff).toISOString().slice(0, 10) !== cutoff || !/^[a-f0-9]{32}$/.test(code)
  ) {
    throw new SyncError("Revisa el código y la fecha de corte.", 422);
  }
  // Conservar el corte confirmado hasta que LibrePaq acepte la ampliación.
  const previous = requireResult(
    await db.from("lp_connections").select("company,state,cutoff").eq("org", org).maybeSingle(),
  );
  if (previous?.company && cutoff > previous.cutoff) {
    throw new SyncError("LC_CUTOFF_MISMATCH", 409);
  }
  const rfc = await fiscalRfc(db, org);
  const token = Array.from(crypto.getRandomValues(new Uint8Array(32)), (x) => x.toString(16).padStart(2, "0"))
    .join("");
  const row = {
    org,
    rfc,
    cutoff: previous?.company ? previous.cutoff : cutoff,
    requested_cutoff: cutoff,
    credential: token,
    state: "connecting",
    modified_by: actor,
    modified_at: new Date().toISOString(),
  };
  requireResult(await db.from("lp_connections").upsert(row, { onConflict: "org", ignoreDuplicates: true }));
  requireResult(await db.from("lp_connections").update(row).eq("org", org).eq("state", "revoked"));
  const link: Link | null = requireResult(
    await db.from("lp_connections").select("*").eq("org", org).single(),
  );
  if (!link) throw new SyncError("No se pudo iniciar la vinculación.");
  if (link.state !== "connecting") throw new SyncError("Ya existe una vinculación.", 409);
  if (cutoff !== (link.requested_cutoff ?? link.cutoff)) throw new SyncError("LC_CUTOFF_MISMATCH", 409);
  // Mantener la credencial ante pérdida del acuse. El receptor valida el mismo vínculo.
  const result = await request(link, "connections", { org, code, rfc, cutoff }).catch(async (error) => {
    // Una apertura ya contabilizada impide ampliar. La RPC remota revirtió la transacción.
    if (link.company && error instanceof SyncError && error.message === "LC_OPENING_LOCKED") {
      requireResult(await db.from("lp_connections").update({
        state: "revoked",
        credential: null,
        requested_cutoff: null,
      }).eq("org", org).eq("modified_at", link.modified_at).eq("state", "connecting"));
    }
    throw error;
  });
  requireResult(
    await db.from("lp_connections").update({ state: "paused", company: result.company, cutoff, requested_cutoff: null, rfc })
      .eq("org", org).eq("modified_at", link.modified_at).eq("state", "connecting").select("org").single(),
  );
  return { company: result.company };
}
