/**
 * Tipo de cambio DOF vía edge `exchange-rates` (extraído de `./index.ts` para
 * cumplir el límite de 200 líneas).
 */
import { todayLocalISO } from "@/lib/date/today";
import { addDaysIso } from "@/lib/date/dateOnly";
import { supabase } from "@/integrations/supabase/client";
import { reportCaughtError } from "@/lib/observability/reportCaughtError";
import type { ExchangeRates } from "./catalogosTypes";

/**
 * Fallback operativo (NO fiscal) cuando la edge `exchange-rates` no responde.
 * Fuente única: cualquier consumidor debe importar esta constante en vez de
 * volver a codificar 17.25/18.5 (Ola 5 · A21).
 */
export const EXCHANGE_RATES_FALLBACK: ExchangeRates = {
  usdMxn: 17.25,
  eurMxn: 18.5,
  esFallback: true,
  eurEsFallback: true,
};

/**
 * @param fecha Día de aplicación en México, ISO `YYYY-MM-DD`. Sólo se omite
 *   para consultar hoy. La edge resuelve la publicación anterior del USD.
 */
export async function fetchExchangeRates(fecha = todayLocalISO()): Promise<ExchangeRates> {
  if (addDaysIso(fecha, 0) !== fecha || fecha > todayLocalISO()) {
    throw new Error("Fecha de aplicación del tipo de cambio inválida.");
  }
  const { data, error } = await supabase.functions.invoke("exchange-rates", { body: { fecha } });
  if (error) {
    // `FunctionsFetchError` = el navegador no logró siquiera contactar la edge
    // (cold start, micro-corte de red, AdBlock). Es transitorio y la app tiene
    // fallback. Sólo dejamos breadcrumb, NO reportamos, y devolvemos los rates
    // fallback para evitar reintentos inútiles de React Query.
    const isFetchError =
      (error as { name?: string })?.name === "FunctionsFetchError";
    if (isFetchError) {
      void import("@sentry/react").then((Sentry) => {
        Sentry.addBreadcrumb({
          category: "exchange_rates",
          level: "warning",
          message: "exchange_rates.fetch_error.fallback",
          data: { name: (error as { name?: string })?.name },
        });
      }).catch(() => undefined);
      return EXCHANGE_RATES_FALLBACK;
    }
    // Errores no transitorios (5xx, JSON inválido) sí van a Sentry vía
    // `reportCaughtError` (13.320.22 · Tanda 1 · S1: reemplaza captura directa
    // para heredar tags de tenant/route/version).
    reportCaughtError(error, { feature: "exchange_rates", op: "edge_invoke" });
    throw error;
  }
  return mapExchangeRates(data, fecha);
}

function publicacionUsd(fuente: unknown, fecha: unknown, aplicacion: string): string | undefined {
  const desde = addDaysIso(aplicacion, -7);
  if (fuente !== "sidof_158" || typeof fecha !== "string" || !desde) return undefined;
  return fecha >= desde && fecha < aplicacion && addDaysIso(fecha, 0) === fecha ? fecha : undefined;
}

function tasaUsdValida(usd: unknown, fuente: unknown, publicacion?: string): usd is number {
  if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) return false;
  return fuente === "manual" || (publicacion != null && usd >= 5 && usd <= 40);
}

/**
 * Normaliza la respuesta 200 de la edge `exchange-rates` al contrato camelCase.
 * FIX-10: la edge usa snake_case (`es_fallback`).
 * RG18 (Ola 3): si el cuerpo viene sin `usdMxn`, estamos mostrando el fallback
 * aunque la edge no lo haya marcado; hay que declararlo.
 * EF-04: igual para el EUR (`eur_es_fallback` o `eurMxn: null`) — en ambos casos
 * el valor mostrado (18.5) es estimado, no un TC real.
 */
function mapExchangeRates(data: Record<string, unknown> | null | undefined, aplicacion: string): ExchangeRates {
  if (!data || data.es_fallback === true) return EXCHANGE_RATES_FALLBACK;
  const { usdMxn: usd, eurMxn: eur, fuente } = data;
  const fechaAplicada = publicacionUsd(fuente, data.fechaAplicada, aplicacion);
  // Una respuesta antigua puede traer un FIX plausible sin procedencia comprobable.
  if (!tasaUsdValida(usd, fuente, fechaAplicada) ||
      (data.fechaSolicitada != null && data.fechaSolicitada !== aplicacion)) return EXCHANGE_RATES_FALLBACK;
  const eurValido = typeof eur === "number" && Number.isFinite(eur) && eur > 0;
  return {
    usdMxn: usd,
    eurMxn: eurValido ? eur : EXCHANGE_RATES_FALLBACK.eurMxn,
    fuente: fuente === "manual" ? "manual" : "sidof_158",
    fechaAplicada,
    esFallback: false,
    eurEsFallback: data.eur_es_fallback === true || !eurValido,
  };
}



