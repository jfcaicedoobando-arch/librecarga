import { consultarSidof, cotejarLiquidacion, RANGO_DIAS, SERIE_USD } from "./banxicoDofUsd.ts";

export { RANGO_DIAS, SERIE_USD };
export const SERIE_EUR = "SF46410";

export interface BanxicoDato { fecha: string; dato: string }
export interface BanxicoResponse {
  bmx?: { series?: Array<{ idSerie?: string; datos?: BanxicoDato[] }> };
}

/**
 * Último dato numérico válido de la serie (sin filtrar por fecha).
 * NO usar para CFDI: puede devolver el FIX de HOY, que es DOF de mañana.
 */
export function extraerUltimoTC(data: BanxicoResponse): number | null {
  const datos = data?.bmx?.series?.[0]?.datos ?? [];
  for (let i = datos.length - 1; i >= 0; i--) {
    const num = Number(datos[i]?.dato);
    if (Number.isFinite(num) && num > 0) return +num.toFixed(4);
  }
  return null;
}

/** Convierte DD/MM/YYYY en una fecha civil ISO. */
export function filaFechaIso(fecha: string | undefined): string | null {
  if (typeof fecha !== "string" || !/^\d{2}\/\d{2}\/\d{4}$/.test(fecha)) return null;
  const iso = fecha.split("/").reverse().join("-");
  const d = new Date(iso + "T00:00:00Z");
  return Number.isFinite(d.valueOf()) && formatFechaBanxico(d) === iso ? iso : null;
}

/** Sólo para filas ya fechadas por publicación. Una observación SIE tiene otra fecha. */
export function extraerPublicacionDof(
  data: BanxicoResponse,
  hoyIso: string,
): { tc: number | null; fechaAplicada?: string } {
  const series = data?.bmx?.series;
  if (series?.length !== 1 || series[0]?.idSerie != null) return { tc: null };
  return datoPrevio(series[0]?.datos, hoyIso);
}

function datoPrevio(datos: BanxicoDato[] | undefined, fecha: string): { tc: number | null; fechaAplicada?: string } {
  let previo: { tc: number; fechaAplicada: string } | undefined;
  for (const fila of datos ?? []) {
    const iso = filaFechaIso(fila?.fecha);
    if (!iso || iso >= fecha || (previo && iso <= previo.fechaAplicada)) continue;
    const num = Number(fila.dato);
    if (Number.isFinite(num) && num > 0) previo = { tc: +num.toFixed(4), fechaAplicada: iso };
  }
  return previo ?? { tc: null };
}

/** Formatea `Date` como `YYYY-MM-DD` usando componentes UTC. */
export function formatFechaBanxico(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * N14 (Ola 4): día civil en America/Mexico_City. La fecha fiscal mexicana
 * (Art. 20 CFF) es la del horario local: entre 18:00 y 23:59 CST el día UTC
 * ya es "mañana" y cualquier corte/llave calculado en UTC queda desfasado.
 * Es la fecha de pago que se coteja con la liquidación en SIE y delimita SIDOF.
 */
export function isoDiaMexico(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(d);
}

/** Rango `{inicio, fin}` de los últimos `dias` días para la consulta SIE. */
export function rangoUltimosDias(
  hoy: Date,
  dias: number = RANGO_DIAS,
): { inicio: string; fin: string } {
  const inicio = new Date(hoy);
  inicio.setUTCDate(inicio.getUTCDate() - dias);
  return { inicio: formatFechaBanxico(inicio), fin: formatFechaBanxico(hoy) };
}

async function pedirSerie(
  serie: string,
  ruta: string,
  token: string,
  signal?: AbortSignal,
): Promise<BanxicoResponse> {
  // Ni el cotejo SIE ni el EUR opcional deben agotar el plazo del USD oficial.
  const limite = AbortSignal.timeout(2_500);
  const url = `https://www.banxico.org.mx/SieAPIRest/service/v1/series/${serie}/datos/${ruta}`;
  const res = await fetch(url, {
    headers: { "Bmx-Token": token, "Accept": "application/json" },
    signal: signal ? AbortSignal.any([limite, signal]) : limite,
    redirect: "error",
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`banxico ${serie} ${res.status}`);
  }
  return (await res.json()) as BanxicoResponse;
}

/** USD según publicación anterior (art. 20 CFF), contrastado con la liquidación SIE del día del pago. */
export async function fetchUsdDof(
  token: string | undefined,
  signal: AbortSignal | undefined,
  fechaObjetivo: Date,
): Promise<{ tc: number | null; fechaAplicada?: string }> {
  signal?.throwIfAborted();
  const pago = isoDiaMexico(fechaObjetivo);
  const [publicacion, liquidacion] = await Promise.all([
    consultarSidof(pago, signal),
    token ? pedirSerie(SERIE_USD, `${pago}/${pago}`, token, signal).catch(() => undefined) : undefined,
  ]);
  signal?.throwIfAborted();
  if (!publicacion || !cotejarLiquidacion(liquidacion, pago, publicacion.tc)) return { tc: null };
  return publicacion;
}

/**
 * EUR: SF46410 no soporta rango para "hoy" (404), sólo `oportuno`.
 * Para fecha histórica intenta rango y devuelve `null` si no hay dato.
 */
export async function fetchEurBanxico(
  token: string | undefined,
  signal: AbortSignal | undefined,
  fechaObjetivo: Date,
  esHoy: boolean,
): Promise<number | null> {
  if (!token) return null;
  if (esHoy) {
    try {
      const json = await pedirSerie(SERIE_EUR, "oportuno", token, signal);
      return json.bmx?.series?.[0]?.idSerie === SERIE_EUR ? extraerUltimoTC(json) : null;
    } catch (err) {
      if (signal?.aborted) throw err;
      return null;
    }
  }
  try {
    const { inicio, fin } = rangoUltimosDias(fechaObjetivo);
    const json = await pedirSerie(SERIE_EUR, `${inicio}/${fin}`, token, signal);
    // N14 (Ola 4): el corte es el día civil MX, no el UTC (ver isoDiaMexico).
    const serie = json.bmx?.series?.[0];
    return serie?.idSerie === SERIE_EUR ? datoPrevio(serie.datos, isoDiaMexico(fechaObjetivo)).tc : null;
  } catch {
    return null;
  }
}
