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
  conciliacion_2027?: boolean;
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
  const headers: Record<string, string> = { Authorization: "Bearer " + link.credential };
  if (!(body instanceof FormData)) headers["Content-Type"] = "application/json";
  if (method === "POST" && (path === "bank-preflight" || path === "bank-statements")) {
    headers["x-lc-bank-mode"] = "document";
  }
  const response = await fetch(apiBase(link) + path, {
    method,
    redirect: "error",
    signal: AbortSignal.timeout(12000),
    headers,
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
