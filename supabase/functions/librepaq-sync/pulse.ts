import { soltarCronLock, tomarCronLock } from "../_shared/cronLock.ts";
import { type Link, requireResult, type SupabaseClient } from "./client.ts";
import { probe, refreshAlerts } from "./monitor.ts";
import { processStatements, samePause } from "./statements.ts";

type Grant = { org: string; ids: string[] };
type Json = (body: unknown, status?: number) => Response;
const lockKey = "librepaq-sync";
const uuid = (v: unknown): v is string =>
  typeof v === "string" && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(v);

function validGrant(value: unknown): value is Grant {
  if (!value || typeof value !== "object" || !("org" in value) || !uuid(value.org) || !("ids" in value)) return false;
  const ids = value.ids;
  return Array.isArray(ids) && ids.length <= 4 && ids.every(uuid) && new Set(ids).size === ids.length;
}

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function pausedLink(db: SupabaseClient, org: string) {
  const link: Link | null = requireResult(
    await db.from("lp_connections").select("*").eq("org", org).eq("state", "paused")
      .eq("conciliacion_2027", true).eq("suspended", false).maybeSingle(),
  );
  return link?.org === org && link.state === "paused" && link.conciliacion_2027 === true &&
      link.suspended === false && link.credential && link.company ? link : null;
}

async function run(db: SupabaseClient, grant: Grant) {
  const link = await pausedLink(db, grant.org);
  if (!link) return 409;
  try {
    // El latido comprueba al receptor sin permiso para desvincular ni reanudar la empresa.
    const checked = await probe(db, link, undefined, "report");
    if (!samePause(checked, link)) return 409;
    let failed = false;
    for (const id of grant.ids) {
      if (!samePause(await pausedLink(db, grant.org), link)) return 409;
      // El error ya se registró en el acuse de este PDF. El siguiente vuelve a validar el vínculo.
      if ((await processStatements(db, id, link)).failed) failed = true;
    }
    return failed ? 502 : 200;
  } finally {
    await refreshAlerts(db, grant.org);
  }
}

// La empresa y los documentos proceden exclusivamente del consumo atómico en PostgreSQL.
// El cron general conserva su propia autenticación. No hay alternativa si el pulso falla.
export async function bankPulse(headers: Headers, client: () => SupabaseClient, json: Json) {
  const nonce = headers.get("X-Cron-Secret") ?? "";
  if (!/^[0-9a-f]{64}$/.test(nonce)) return json({ ok: false }, 401);
  try {
    const db = client();
    const grant: unknown = requireResult(await db.rpc("lp_consume_bank_pulse", { p_digest: await digest(nonce) }));
    if (!validGrant(grant)) return json({ ok: false }, 401);
    const lock = await tomarCronLock(db, lockKey, 3600);
    if (lock === "ocupado") return json({ ok: true, skipped: "locked" });
    if (lock !== "tomado") return json({ ok: false }, 503);
    try {
      const status = await run(db, grant);
      return json({ ok: status === 200 }, status);
    } finally {
      await soltarCronLock(db, lockKey);
    }
  } catch {
    return json({ ok: false }, 503);
  }
}
