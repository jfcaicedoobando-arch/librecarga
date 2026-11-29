/**
 * Helpers para fechas "date-only" (`YYYY-MM-DD`) ancladas a hora LOCAL
 * (México), complementarios de `todayLocalISO` (`src/lib/date/today.ts`).
 *
 * B-089: `new Date('2026-07-28')` y `parseISO('2026-07-28')` parsean el
 * date-only como MEDIANOCHE UTC — en México (UTC−6) eso es 18:00 del día
 * ANTERIOR, y cualquier comparación "vs hoy" se desfasa un día (tarifa que
 * vence hoy dada por vencida, "vencida hace 1 d" falso, KPI ≤7d que incluye
 * las de 8). Regla: todo date-only se ancla a medianoche LOCAL.
 */

import { hoyMx } from "./hoyMx";

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Límites civiles de un mes gregoriano YYYY-MM, entre 0001 y 9999.
 * UTC sólo representa componentes civiles: no convierte instantes de negocio
 * ni cuenta días dividiendo duraciones; no depende de zona local o DST.
 * El parseo ISO conserva años 0001–0099, a diferencia de new Date(y, m, d).
 * No cambia el contrato LOCAL de los helpers existentes.
 */
export function calendarMonthBoundsIso(month: string): { start: string; end: string } | null {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < "0001-01") return null;
  const start = `${month}-01`;
  const last = new Date(`${start}T00:00:00.000Z`);
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return { start, end: last.toISOString().slice(0, 10) };
}

/**
 * Parsea un date-only `YYYY-MM-DD` como medianoche LOCAL. Si el string trae
 * hora (ISO completo), delega al parseo nativo.
 */
export function parseDateOnlyLocal(iso: string): Date {
  if (DATE_ONLY_RE.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  return new Date(iso);
}

/**
 * Suma días naturales a un date-only `YYYY-MM-DD` y devuelve otro date-only.
 * Espejo exacto de `fecha_emision + dias_credito` en Postgres, usado para
 * previsualizar el vencimiento de una factura antes de guardarla (v13.331.9).
 * Devuelve `null` si la fecha o los días no son válidos.
 */
export function addDaysIso(iso: string | null | undefined, days: number): string | null {
  if (!iso || !DATE_ONLY_RE.test(iso.slice(0, 10))) return null;
  if (!Number.isFinite(days)) return null;
  const base = parseDateOnlyLocal(iso.slice(0, 10));
  base.setDate(base.getDate() + Math.trunc(days));
  const y = base.getFullYear();
  const m = String(base.getMonth() + 1).padStart(2, "0");
  const d = String(base.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}



/**
 * Días naturales de hoy (medianoche local) a la fecha date-only dada.
 * Negativo si ya pasó. Usa Math.round para ser inmune al cambio de horario
 * (DST), a diferencia de Math.floor((utcMs - hoyMs) / 86400000).
 */
export function diasHastaFecha(iso: string, hoy: Date = parseDateOnlyLocal(hoyMx())): number {
  const target = parseDateOnlyLocal(iso);
  const base = new Date(hoy);
  base.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - base.getTime()) / 86_400_000);
}

/**
 * Q-15.1 · Formatea un `Date` a `YYYY-MM-DD` usando sus componentes LOCALES.
 * Es el espejo exacto de `parseDateOnlyLocal`: si el Date se creó con
 * `new Date(y, m, d)` (medianoche local), este helper devuelve ese mismo día
 * en cualquier zona horaria. Usar `isoUtcDay` sobre un Date local corre el
 * día uno hacia atrás en zonas UTC+ (off-by-one de semanas del flujo).
 */
export function formatDateOnlyLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/**
 * Ola 19 · paso 1: ÚNICA fuente de verdad para "días entre dos fechas".
 *
 * Antes cada pantalla reescribía `(a - b) / (1000*60*60*24)` con redondeo
 * distinto (`floor`/`round`/`ceil`), así que la misma factura podía mostrar
 * 30 o 31 días vencidos según dónde se viera, y el cambio de horario (DST)
 * movía el resultado un día. Aquí se ancla cada extremo a la MEDIANOCHE
 * LOCAL y se usa `Math.round`, que es inmune a la hora ganada/perdida.
 *
 * Acepta date-only (`YYYY-MM-DD`), ISO con hora o `Date`.
 * Resultado positivo = `hasta` es posterior a `desde`.
 */
export function diffDiasCalendario(
  desde: Date | string,
  hasta: Date | string,
): number {
  const a = aMedianocheLocal(desde);
  const b = aMedianocheLocal(hasta);
  return Math.round((b - a) / 86_400_000);
}

/** Diferencia en días civiles UTC entre dos date-only `YYYY-MM-DD` (inmune a DST). */
export function diffDiasCivilUtc(desdeIso: string, hastaIso: string): number {
  const [y1, m1, d1] = desdeIso.split("-").map(Number);
  const [y2, m2, d2] = hastaIso.split("-").map(Number);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/**
 * Días que lleva vencida una fecha respecto a `hoy` (positivo = ya venció).
 * Espejo exacto de `diffDiasCalendario(vencimiento, hoy)`.
 */
export function diasVencidos(vencimiento: Date | string, hoy: Date | string = hoyMx()): number {
  return diffDiasCalendario(vencimiento, hoy);
}

function aMedianocheLocal(v: Date | string): number {
  const d = typeof v === "string" ? parseDateOnlyLocal(v) : new Date(v);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
