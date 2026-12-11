/**
 * P1 modo (v13.823.366) — Resuelve qué transportista y referencia de tracking
 * aplica según el modo del embarque.
 *
 * Antes `TrackingNavieraActions` trataba cualquier modo distinto de Marítimo
 * como Aéreo: un embarque Terrestre pedía "aerolínea y MAWB". Ahora:
 * - Marítimo y Multimodal → naviera + BL Master.
 * - Aéreo → aerolínea + MAWB.
 * - Terrestre (y cualquier otro modo) → sin tracking de transportista; el
 *   seguimiento se registra manualmente con "Registrar evento".
 */
export interface TrackingCarrierInput {
  modo: string;
  naviera: string | null;
  aerolinea: string | null;
  blMaster: string | null;
  mawb: string | null;
}

export interface TrackingCarrier {
  esMaritimo: boolean;
  carrier: string | null;
  referencia: string | null;
  refLabel: "BL Master" | "MAWB";
  /** Texto del aviso cuando no hay transportista ni referencia capturados. */
  capturaFaltante: string;
}

/** Modos con tracking web por transportista marítimo. */
const MODOS_MARITIMOS = new Set(["Marítimo", "Multimodal"]);

export function resolverTrackingCarrier(input: TrackingCarrierInput): TrackingCarrier | null {
  if (MODOS_MARITIMOS.has(input.modo)) {
    return {
      esMaritimo: true,
      carrier: input.naviera,
      referencia: input.blMaster,
      refLabel: "BL Master",
      capturaFaltante: "naviera y el BL Master",
    };
  }
  if (input.modo === "Aéreo") {
    return {
      esMaritimo: false,
      carrier: input.aerolinea,
      referencia: input.mawb,
      refLabel: "MAWB",
      capturaFaltante: "aerolínea y el MAWB",
    };
  }
  // Terrestre y otros modos: sin consulta web de transportista.
  return null;
}

export interface NavieraTrackingRow {
  name: string;
  code: string;
  tracking_url_template: string | null;
}

/**
 * Enlaces oficiales conocidos por nombre/código normalizado cuando el catálogo
 * aún no tiene `tracking_url_template` guardado en BD. La columna en BD siempre
 * tiene prioridad cuando está configurada.
 */
const DEFAULT_TRACKING_URLS: Record<string, string> = {
  "TS LINES": "http://tslines.container-tracking.org/",
  TSLINES: "http://tslines.container-tracking.org/",
  TSL: "http://tslines.container-tracking.org/",
  TSLY: "http://tslines.container-tracking.org/",
};

function normalizarClaveNaviera(valor: string): string {
  return valor.trim().toUpperCase();
}

function esUrlHttpSegura(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Resuelve la URL de tracking marítimo combinando el catálogo `navieras`
 * (prioritario) con el mapa de URLs predeterminadas y sustituyendo `{BL}`.
 */
export function resolverUrlTrackingNaviera(
  navieras: readonly NavieraTrackingRow[],
  naviera: string | null,
  referencia: string | null,
  esMaritimo: boolean,
): string | null {
  if (!esMaritimo || !naviera || !referencia) return null;
  const clave = normalizarClaveNaviera(naviera);
  if (!clave) return null;
  const row = navieras.find(
    (n) => normalizarClaveNaviera(n.name) === clave || normalizarClaveNaviera(n.code) === clave,
  );
  const templateDb = row?.tracking_url_template?.trim() || null;
  const templateFallback =
    DEFAULT_TRACKING_URLS[clave] ??
    (row ? DEFAULT_TRACKING_URLS[normalizarClaveNaviera(row.name)] ?? DEFAULT_TRACKING_URLS[normalizarClaveNaviera(row.code)] : undefined) ??
    null;
  const template = templateDb ?? templateFallback;
  if (!template) return null;
  const resolved = template.replace("{BL}", encodeURIComponent(referencia.trim()));
  return esUrlHttpSegura(resolved) ? resolved : null;
}
