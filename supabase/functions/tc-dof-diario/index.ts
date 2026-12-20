/**
 * tc-dof-diario — cron diario que guarda el TC de Publicación DOF (USD/EUR)
 * en la tabla interna `public.tipos_cambio_dof`.
 *
 * Auth: header `X-Cron-Secret` == `CRON_SECRET` (cron-only).
 *
 * Body opcional:
 *   { "dias": 30 }  → backfill de los últimos N días (idempotente).
 *
 * Nunca guarda valores estimados: si Banxico no responde el TC USD, ese día
 * simplemente no se registra y el error queda en logs/Sentry.
 */
import { createClient } from "npm:@supabase/supabase-js@2.120.1";
import { timingSafeEqual } from "../_shared/timingSafe.ts";
import { buildCors, handlePreflightStrict } from "../_shared/cors.ts";
import { createLogger } from "../_shared/logger.ts";
import { withCronMonitor, captureEdgeException } from "../_shared/sentry.ts";
import {
  fetchEurBanxico,
  fetchUsdDof,
  isoDiaMexico,
} from "../_shared/banxicoDof.ts";

const FETCH_TIMEOUT_MS = 10_000;
const MAX_DIAS_BACKFILL = 90;

/** Valida el secreto de cron (R3 · P3: comparación constante en tiempo). */
export function checkCronSecret(
  secret: string | undefined,
  headerValue: string | null,
): boolean {
  return !!secret && headerValue != null && timingSafeEqual(headerValue, secret);
}

/** Normaliza el parámetro `dias` (1 = sólo hoy). */
export function normalizarDias(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return 1;
  return Math.min(Math.floor(n), MAX_DIAS_BACKFILL);
}

/** Lista de fechas objetivo (hoy hacia atrás) en formato ISO. */
export function fechasObjetivo(hoy: Date, dias: number): Date[] {
  const out: Date[] = [];
  for (let i = 0; i < dias; i++) {
    const d = new Date(hoy);
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d);
  }
  return out;
}

interface RegistroTc {
  fecha: string;
  usd_mxn: number;
  eur_mxn: number | null;
  fuente: string;
  origen: string;
  fecha_publicacion_usd: string | null;
}

/** Obtiene el registro de un día; `null` si Banxico no dio TC USD. */
export async function construirRegistro(
  token: string,
  fecha: Date,
  esHoy: boolean,
  signal?: AbortSignal,
): Promise<RegistroTc | null> {
  const [usd, eur] = await Promise.all([
    fetchUsdDof(token, signal, fecha),
    fetchEurBanxico(token, signal, fecha, esHoy),
  ]);
  if (usd.tc == null) return null;
  return {
    // N14 (Ola 4): la fila se registra con el día civil MX; antes el UTC
    // escribía el TC de hoy con la fecha de "mañana" entre 18:00 y 23:59 CST.
    fecha: isoDiaMexico(fecha),
    usd_mxn: usd.tc,
    eur_mxn: eur,
    fuente: "banxico_sie",
    origen: "cron",
    fecha_publicacion_usd: usd.fechaAplicada ?? null,
  };
}

Deno.serve(withCronMonitor("tc-dof-diario", "tc-dof-diario", async (req) => {
  const preflight = handlePreflightStrict(req);
  if (preflight) return preflight;
  const corsHeaders = buildCors(req);
  const log = createLogger(req, "tc-dof-diario");
  const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  const cronSecret = Deno.env.get("CRON_SECRET");
  if (!checkCronSecret(cronSecret, req.headers.get("X-Cron-Secret"))) {
    log.finish(401, "unauthorized_cron");
    return json({ ok: false, error: "Unauthorized" }, 401);
  }

  const token = Deno.env.get("BANXICO_SIE_TOKEN");
  if (!token) {
    log.finish(500, "sin_token_banxico");
    return json({ ok: false, error: "BANXICO_SIE_TOKEN no configurado" }, 500);
  }

  let dias = 1;
  try {
    const body = await req.clone().json();
    dias = normalizarDias(body?.dias ?? 1);
  } catch { /* sin body → sólo hoy */ }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS * dias);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    const BATCH_SIZE = 10;
    let pendientes: RegistroTc[] = [];
    let guardados = 0;
    const omitidos: string[] = [];
    const fechas = fechasObjetivo(new Date(), dias);

    const flush = async () => {
      if (pendientes.length === 0) return;
      // Idempotente: la PK es `fecha`, así que correr dos veces el mismo día
      // actualiza en vez de duplicar.
      const { error } = await admin
        .from("tipos_cambio_dof")
        .upsert(pendientes, { onConflict: "fecha" });
      if (error) throw error;
      guardados += pendientes.length;
      pendientes = [];
    };

    for (let i = 0; i < fechas.length; i++) {
      const reg = await construirRegistro(token, fechas[i], i === 0, ctrl.signal);
      if (reg) {
        pendientes.push(reg);
        if (pendientes.length >= BATCH_SIZE) await flush();
      } else {
        omitidos.push(isoDiaMexico(fechas[i]));
      }
    }
    await flush();

    if (guardados === 0 && omitidos.length > 0) {
      log.finish(502, "tc_dof_sin_datos", {
        payload: { guardados: 0, omitidos: omitidos.length },
      });
      return json({ ok: false, guardados: 0, omitidos }, 502);
    }

    log.finish(200, "tc_dof_ok", {
      payload: { guardados, omitidos: omitidos.length },
    });
    return json({ ok: true, guardados, omitidos }, 200);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[tc-dof-diario]", message);
    await captureEdgeException(err, { fn: "tc-dof-diario", status_code: 500 });
    log.finish(500, "tc_dof_error", { payload: { error: message } });
    return json({ ok: false, error: message }, 500);
  } finally {
    clearTimeout(timer);
  }
}, {
  schedule: { type: "crontab", value: "5 13 * * *" },
  timezone: "UTC",
  shouldCheckIn: (req) => req.method !== "OPTIONS" &&
    checkCronSecret(Deno.env.get("CRON_SECRET"), req.headers.get("X-Cron-Secret")),
}));
