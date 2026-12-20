/**
 * rep-retry-nocturno — Cron nocturno que revisa REPs pendientes (v_pagos_rep_pendientes)
 * y crea alertas en `alertas_sistema` para el equipo de facturación cuando queda
 * poco tiempo antes de la fecha límite SAT.
 *
 * NO reintenta timbrar automáticamente: el timbrado consume créditos y requiere
 * validación humana del método/forma de pago. La alerta lleva al operador a la
 * pantalla del pago.
 *
 * Programación: 06:00 CDMX diario (12:00 UTC) vía pg_cron.
 * v13.187.0
 */
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.120.1";
import { corsHeaders } from "../_shared/cors.ts";
import { wrapEdgeHandler } from "../_shared/sentry.ts";
import { jsonResponse } from "../_shared/response.ts";
import { tomarCronLock, soltarCronLock } from "../_shared/cronLock.ts";
import { timingSafeEqual } from "../_shared/timingSafe.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CRON_SECRET = Deno.env.get("CRON_SECRET");

interface PagoPendiente {
  pago_id: string | null;
  factura_id: string | null;
  factura_numero: string | null;
  factura_serie: string | null;
  organization_id: string | null;
  dias_restantes: number | null;
  fecha_limite_rep: string | null;
  monto_aplicado_factura: number | null;
  moneda: string | null;
}

function severityFor(dias: number | null): "info" | "warning" | "critical" {
  if (dias == null) return "info";
  if (dias <= 1) return "critical";
  if (dias <= 5) return "warning";
  return "info";
}

Deno.serve(wrapEdgeHandler("rep-retry-nocturno", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  // Cron-only endpoint: exigimos X-Cron-Secret (mismo patrón que auditoria-snapshot-daily).
  // R3 · P3: comparación constante en tiempo (patrón _shared/timingSafe.ts).
  if (!CRON_SECRET || !timingSafeEqual(req.headers.get("X-Cron-Secret") ?? "", CRON_SECRET)) {
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } });

  // R3 · P3: mutex anti-traslape — dos corridas concurrentes pasaban el
  // SELECT de dedupe y una reventaba el batch completo con 23505 (alertas
  // REP perdidas). "error" = RPC no disponible → fail-open capturado en
  // Sentry (la inserción fila a fila tolerante a 23505 sigue protegiendo).
  const lock = await tomarCronLock(admin, "rep-retry-nocturno", 3600);
  if (lock === "ocupado") return jsonResponse({ ok: true, skipped: "locked" });

  try {
    return await ejecutar(admin);
  } finally {
    if (lock === "tomado") await soltarCronLock(admin, "rep-retry-nocturno");
  }
}));

async function ejecutar(admin: SupabaseClient): Promise<Response> {
  const { data: pendientes, error } = await admin
    .from("v_pagos_rep_pendientes")
    .select("pago_id, factura_id, factura_numero, factura_serie, organization_id, dias_restantes, fecha_limite_rep, monto_aplicado_factura, moneda")
    .lte("dias_restantes", 7);

  if (error) return jsonResponse({ error: "query_failed", detail: error.message }, 500);

  const rows = pendientes ?? [];
  const alertas = rows
    .filter((r) => r.pago_id && r.factura_id)
    .map((r) => {
      const folio = `${r.factura_serie ?? ""}${r.factura_numero ?? ""}`.trim() || r.factura_id;
      const sev = severityFor(r.dias_restantes);
      return {
        source: "rep_retry_nocturno",
        severity: sev,
        message:
          sev === "critical"
            ? `REP pendiente: la factura ${folio} vence su plazo SAT en ${r.dias_restantes ?? 0} día(s).`
            : `REP pendiente: factura ${folio} — ${r.dias_restantes ?? 0} días restantes para timbrar el complemento de pago.`,
        dedupe_key: `rep_pendiente:${r.pago_id}`,
        payload: {
          pago_id: r.pago_id,
          factura_id: r.factura_id,
          organization_id: r.organization_id,
          dias_restantes: r.dias_restantes,
          fecha_limite_rep: r.fecha_limite_rep,
          monto: r.monto_aplicado_factura,
          moneda: r.moneda,
        },
      };
    });

  if (alertas.length === 0) return jsonResponse({ ok: true, revisados: rows.length, alertas: 0 });

  // El índice único de dedupe_key es parcial (WHERE acknowledged_at IS NULL) —
  // filtramos manualmente para no duplicar alertas ya abiertas.
  const keys = alertas.map((a) => a.dedupe_key);
  const abiertos = new Set<string>();
  const DEDUPE_CHUNK = 100;
  for (let i = 0; i < keys.length; i += DEDUPE_CHUNK) {
    const chunk = keys.slice(i, i + DEDUPE_CHUNK);
    const { data: existentes, error: existErr } = await admin
      .from("alertas_sistema")
      .select("dedupe_key")
      .in("dedupe_key", chunk)
      .is("acknowledged_at", null);
    if (existErr) return jsonResponse({ error: "dedupe_query_failed", detail: existErr.message }, 500);
    for (const e of existentes ?? []) abiertos.add(e.dedupe_key);
  }
  const nuevas = alertas.filter((a) => !abiertos.has(a.dedupe_key));
  if (nuevas.length === 0) return jsonResponse({ ok: true, revisados: rows.length, alertas: 0, reabiertas: 0 });

  // R3 · P3: inserción fila a fila tolerante a 23505. El índice único parcial
  // de dedupe_key no es inferible por ON CONFLICT (42P10), así que un choque
  // de dedupe se detecta por código y se OMITE sólo esa fila — antes un solo
  // duplicado reventaba el batch completo y se perdían TODAS las alertas de
  // la corrida.
  let insertadas = 0;
  let omitidas = 0;
  for (const alerta of nuevas) {
    const { error: upErr } = await admin.from("alertas_sistema").insert(alerta);
    if (!upErr) {
      insertadas += 1;
      continue;
    }
    if (upErr.code === "23505") {
      omitidas += 1;
      continue;
    }
    return jsonResponse({ error: "insert_failed", detail: upErr.message, insertadas }, 500);
  }

  return jsonResponse({ ok: true, revisados: rows.length, alertas: insertadas, omitidas_dedupe: omitidas });
}
