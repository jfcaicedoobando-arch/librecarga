/**
 * tc-dof-diario — guarda la publicación anterior del USD (SIDOF 158)
 * y, cuando hay dato de Banxico, la referencia EUR en `public.tipos_cambio_dof`.
 *
 * Auth: header `X-Cron-Secret` == `CRON_SECRET` (cron-only).
 *
 * Body opcional:
 *   { "dias": 30 }  → backfill de los últimos N días (idempotente).
 *
 * Sin publicación válida o si el cotejo SIE discrepa, se omite el día.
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
  fuente: "sidof_158";
  origen: "cron";
  fecha_publicacion_usd: string;
}

/** El token de Banxico sólo habilita el cotejo de USD y la referencia EUR. */
export async function construirRegistro(
  token: string | undefined,
  fecha: Date,
  esHoy: boolean,
  signal?: AbortSignal,
): Promise<RegistroTc | null> {
  const [usd, eur] = await Promise.all([
    fetchUsdDof(token, signal, fecha),
    fetchEurBanxico(token, signal, fecha, esHoy),
  ]);
  if (usd.tc == null || !usd.fechaAplicada) return null;
  return {
    // N14 (Ola 4): la fila se registra con el día civil MX; antes el UTC
    // escribía el TC de hoy con la fecha de "mañana" entre 18:00 y 23:59 CST.
    fecha: isoDiaMexico(fecha),
    usd_mxn: usd.tc,
    eur_mxn: eur,
    fuente: "sidof_158",
    origen: "cron",
    fecha_publicacion_usd: usd.fechaAplicada,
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
    const protegidos: string[] = [];
    const fechas = fechasObjetivo(new Date(), dias);

    const flush = async () => {
      if (pendientes.length === 0) return;
      // El trigger omite las fechas manuales aun si se ajustan en paralelo.
      // RETURNING sólo contiene inserciones y actualizaciones efectivas.
      const { data, error } = await admin
        .from("tipos_cambio_dof")
        .upsert(pendientes, { onConflict: "fecha" })
        .select("fecha");
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error("No se pudieron verificar las fechas guardadas");
      const escritas = new Set(data.map((fila) => fila.fecha));
      guardados += escritas.size;
      for (const { fecha } of pendientes) {
        if (!escritas.has(fecha)) protegidos.push(fecha);
      }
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
        payload: { guardados: 0, omitidos: omitidos.length, protegidos: protegidos.length },
      });
      return json({ ok: false, guardados: 0, omitidos, protegidos }, 502);
    }

    log.finish(200, "tc_dof_ok", {
      payload: { guardados, omitidos: omitidos.length, protegidos: protegidos.length },
    });
    return json({ ok: true, guardados, omitidos, protegidos }, 200);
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
