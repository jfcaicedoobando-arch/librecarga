import { format } from "date-fns/format";
import { parseISO } from "date-fns/parseISO";
import { es } from "date-fns/locale/es";
import type { Locale } from "date-fns";

/** Formatea una fecha ISO a formato legible. Acepta formato y locale opcionales. */
export const formatDate = (
  dateStr: string,
  formatStr: string = 'dd/MM/yyyy',
  options?: { locale?: Locale },
): string => {
  if (!dateStr) return '-';
  try {
    return format(parseISO(dateStr), formatStr, { locale: options?.locale ?? es });
  } catch {
    return dateStr;
  }
};

export function formatPeriodoFechas(desde?: string | null, hasta?: string | null): string {
  if (desde && hasta) return `${formatDate(desde)} al ${formatDate(hasta)}`;
  if (desde) return `Desde ${formatDate(desde)}`;
  if (hasta) return `Hasta ${formatDate(hasta)}`;
  return "Histórico completo";
}

/**
 * Zona horaria de negocio. Sin fijarla, un usuario con la laptop en otra zona
 * (o un runner de CI en UTC) veía un día distinto al del listado. Se puede
 * sobrescribir pasando `timeZone` en las opciones.
 */
export const TZ_MX = "America/Mexico_City";

function withTz(options: Intl.DateTimeFormatOptions = {}): Intl.DateTimeFormatOptions {
  return { timeZone: TZ_MX, ...options };
}

function parseValidDate(value: Date | string): Date | null {
  const d = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Formato corto día+mes+hora (es-MX), p.ej. "17 jun, 14:35".
 * Usado por la campanita de notificaciones del portal.
 */
export function formatDateTimeShort(iso: string): string {
  if (!iso) return "-";
  try {
    const d = parseValidDate(iso);
    if (!d) return iso;
    return d.toLocaleDateString("es-MX", withTz({ day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }));
  } catch {
    return iso;
  }
}

/**
 * Fecha corta es-MX (dd/mm/aaaa por defecto). Acepta ISO `yyyy-mm-dd`
 * (se ancla a mediodía para evitar shifts de zona horaria) o ISO con hora.
 * Opciones passthrough a `toLocaleDateString`.
 * PR-5 · Ítem 3.4: reemplaza `new Date(iso).toLocaleDateString("es-MX", …)` inline.
 *
 * @deprecated Ola 5 · V-14 — usa `formatFechaDia` (dd/mm/aaaa con fallback "—")
 * o `formatFechaHora`. Se conserva sólo para los call-sites históricos; el
 * ratchet `formatfechaes-deprecado.test.ts` impide que crezcan.
 */
export function formatFechaEs(
  iso: string | null | undefined,
  options?: Intl.DateTimeFormatOptions,
): string {
  if (!iso) return "-";
  try {
    // Una fecha "sólo día" no tiene hora: se ancla a mediodía UTC para que
    // ninguna zona horaria la corra al día anterior/siguiente.
    const soloDia = /^\d{4}-\d{2}-\d{2}$/.test(iso);
    const d = parseValidDate(soloDia ? `${iso}T12:00:00Z` : iso);
    if (!d) return iso;
    return d.toLocaleDateString("es-MX", withTz(options));
  } catch {
    return iso;
  }
}

/** Fecha + hora corta es-MX (`dateStyle: "short"` + `timeStyle: "short"`). */
export function formatFechaHora(
  iso: string | null | undefined,
  options: Intl.DateTimeFormatOptions = { dateStyle: "short", timeStyle: "short" },
): string {
  if (!iso) return "-";
  try {
    const d = parseValidDate(iso);
    return d ? d.toLocaleString("es-MX", withTz(options)) : iso;
  } catch {
    return iso;
  }
}

/**
 * FIX 6 (P3) — Fecha + hora para insertar dentro de una frase (toasts,
 * correos). Usa reloj de 24 h en TZ_MX. Ejemplo: "03/08/2026 a las 14:35".
 */
export function formatFechaHoraTexto(iso: string | null | undefined): string {
  if (!iso) return "-";
  try {
    const d = parseValidDate(iso);
    if (!d) return iso;
    const fecha = d.toLocaleDateString("es-MX", withTz({ day: "2-digit", month: "2-digit", year: "numeric" }));
    const hora = d.toLocaleTimeString("es-MX", withTz({ hour: "2-digit", minute: "2-digit", hour12: false }));
    return `${fecha} a las ${hora}`;
  } catch {
    return iso;
  }
}

/** Fecha larga es-MX ("lunes, 23 de julio de 2026"), con capitalización opcional. */
export function formatFechaLarga(
  date: Date | string | null | undefined,
  options: Intl.DateTimeFormatOptions = { weekday: "long", day: "numeric", month: "long", year: "numeric" },
  capitalize = true,
): string {
  if (!date) return "-";
  try {
    const anchored =
      typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T12:00:00Z` : date;
    const d = parseValidDate(anchored);
    if (!d) return String(date);
    const s = d.toLocaleDateString("es-MX", withTz(options));
    return capitalize ? s.charAt(0).toUpperCase() + s.slice(1) : s;
  } catch {
    return String(date);
  }
}

/** Fecha + hora corta numérica unificada: "dd/MM/yyyy, HH:mm" (24 h, TZ_MX). */
export function formatFechaHoraCorta(iso: string | null | undefined): string {
  if (!iso) return "-";
  try {
    const d = parseValidDate(iso);
    if (!d) return iso;
    const fecha = d.toLocaleDateString("es-MX", withTz({ day: "2-digit", month: "2-digit", year: "numeric" }));
    const hora = d.toLocaleTimeString("es-MX", withTz({ hour: "2-digit", minute: "2-digit", hour12: false }));
    return `${fecha}, ${hora}`;
  } catch {
    return iso;
  }
}

/**
 * Ola C · UI-04 — Fecha "sólo día" en el canon de la app: `dd/MM/yyyy`, TZ_MX.
 * Es el único formateador que deben usar los módulos (`src/features`, `src/pdf`);
 * antes cada pantalla repetía `formatFechaEs(iso, { day, month, year })` con
 * fallbacks distintos ("—", "s/f", "").
 *
 * @param fallback texto cuando la fecha es nula o no parseable (default "—").
 */
export function formatFechaDia(
  valor: string | Date | null | undefined,
  fallback = "—",
): string {
  if (!valor) return fallback;
  if (valor instanceof Date) {
    // Un `Date` que llega aquí es un día de calendario (Calendar/date-fns lo
    // crea a medianoche LOCAL). Pasarlo por `toISOString()` y reformatear en
    // TZ_MX restaba un día (01/10 → 30/09). Se toman las partes locales.
    if (Number.isNaN(valor.getTime())) return fallback;
    const p = (n: number) => String(n).padStart(2, "0");
    return `${p(valor.getDate())}/${p(valor.getMonth() + 1)}/${valor.getFullYear()}`;
  }
  const iso = valor;
  // Node no lanza con fechas inválidas (devuelve "Invalid Date"): se valida antes.
  const soloDia = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  if (Number.isNaN(new Date(soloDia ? `${iso}T12:00:00Z` : iso).getTime())) {
    return fallback;
  }
  const s = formatFechaEs(iso, { day: "2-digit", month: "2-digit", year: "numeric" });
  if (!s || s === "-" || s === iso) return fallback;
  return s;
}

