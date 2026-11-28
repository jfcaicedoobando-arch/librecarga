/** Formatos numéricos y de moneda. */

// Caché de Intl.NumberFormat por moneda y precisión: construir uno por render costaba
// ~600 constructores en CxP y ~4,000 en conciliación. Mantén el Map interno
// (no exportar) para preservar la API pública.
const currencyFormatterCache = new Map<string, Intl.NumberFormat>();
const getCurrencyFormatter = (currency: string, decimals?: number): Intl.NumberFormat => {
  const normalized = /^[A-Z]{3}$/i.test(currency) ? currency.toUpperCase() : "MXN";
  const key = `${normalized}:${decimals ?? "default"}`;
  let f = currencyFormatterCache.get(key);
  if (!f) {
    const build = (c: string) => new Intl.NumberFormat("es-MX", {
      style: "currency", currency: c, minimumFractionDigits: decimals ?? 2,
      ...(decimals === undefined ? {} : { maximumFractionDigits: decimals }),
    });
    try { f = build(normalized); } catch { f = build("MXN"); }
    currencyFormatterCache.set(key, f);
  }
  return f;
};

const compactFormatterCache = new Map<string, Intl.NumberFormat>();
const getCompactFormatter = (key: string): Intl.NumberFormat => {
  let f = compactFormatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 0 });
    compactFormatterCache.set(key, f);
  }
  return f;
};

const numberFormatterCache = new Map<string, Intl.NumberFormat>();
const getNumberFormatter = (min: number, max: number): Intl.NumberFormat => {
  const key = `${min}:${max}`;
  let f = numberFormatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat("es-MX", { minimumFractionDigits: min, maximumFractionDigits: max });
    numberFormatterCache.set(key, f);
  }
  return f;
};

export const formatCurrency = (
  amount: number,
  currency: string = 'MXN',
  options: { decimals?: number } = {},
): string => {
  if (!Number.isFinite(amount)) return "—";
  const safeCurrency = /^[A-Z]{3}$/i.test(currency) ? currency.toUpperCase() : "MXN";
  // Intl rounds directly, including negative half ties; never pre-round with Math.round.
  const raw = getCurrencyFormatter(safeCurrency, options.decimals).format(amount);
  // Normaliza NBSP (Intl separa código/símbolo con U+00A0 para algunas monedas
  // como USD/EUR) a espacio normal para output consistente entre monedas.
  const formatted = raw.replace(/\u00a0/g, ' ');
  // Intl con MXN devuelve "$57,000.00" (sin código). Forzamos el prefijo "MXN " para
  // mantener consistencia con USD/EUR y evitar ambigüedad entre USD y MXN.
  const conCodigo = safeCurrency === 'MXN' && !formatted.startsWith('MXN')
    ? `MXN ${formatted.replace(/^(-?)\$\s?/, '$1')}`
    : formatted;
  // B-053 (v13.320.40): normaliza el signo negativo para TODAS las monedas
  // (no sólo MXN) para que siempre sea "CODE -monto" y nunca "-CODE monto".
  const match = conCodigo.match(/^(-)?([A-Z]{3})\s*(-)?\s*\$?\s?(.*)$/);
  if (match) {
    const signo = match[1] ?? match[3] ?? '';
    const codigo = match[2];
    const resto = match[4];
    return signo ? `${codigo} -${resto}` : `${codigo} ${resto}`;
  }
  return conCodigo;
};

/** Wrapper canónico para montos en USD (DRY: reemplaza `usdFormatter` locales del feature costeo). */
export const formatUSD = (amount: number): string => formatCurrency(amount, "USD");

/**
 * Formatea moneda con fallback defensivo cuando el valor no es un número finito.
 * DRY: reemplaza el `fmtMoney` local de `cierreCheckFormatters.ts`.
 */
export const formatCurrencySafe = (value: unknown, currency: string = "MXN"): string => {
  if (value === null || value === undefined) return "—";
  if (typeof value === "string" && value.trim() === "") return "—";
  const num = Number(value);
  if (!Number.isFinite(num)) return String(value);
  return formatCurrency(num, currency);
};

/**
 * Formato de moneda compacto para KPIs/tarjetas estrechas.
 *
 * Usa `Intl.NumberFormat` con `notation: "compact"` para evitar truncamiento
 * tipo "USD 1,234,5…" en columnas angostas.
 */
/** Número compacto sin símbolo de moneda, para ejes de gráficas donde la unidad ya se indica una sola vez. */
export const formatCompactNumber = (amount: number): string => {
  const safe = Number.isFinite(amount) ? amount : 0;
  return getCompactFormatter("compact:1").format(safe);
};

export const formatCurrencyCompact = (amount: number, currency: string = "MXN"): string => {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = getCompactFormatter("compact:1").format(safe);
  return `${currency} ${formatted}`;
};

/** Formatea un número entero/decimal con separadores de miles mexicanos. */
export const formatNumber = (
  value: number | null | undefined,
  options: { decimals?: number; suffix?: string; minimumFractionDigits?: number; maximumFractionDigits?: number } = {},
): string => {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  const { decimals, suffix } = options;
  const min = options.minimumFractionDigits ?? decimals ?? 0;
  const max = options.maximumFractionDigits ?? decimals ?? Math.max(min, Number.isInteger(value) ? 0 : 2);
  const formatted = getNumberFormatter(min, max).format(value);
  return suffix ? `${formatted} ${suffix}` : formatted;
};

/** Formatea un tipo de cambio con 4 decimales (SAT/Banxico). Devuelve "—" si no es finito o <= 0. */
export const formatTipoCambio = (tc: number | null | undefined): string => {
  if (tc === null || tc === undefined || !Number.isFinite(tc) || tc <= 0) return "—";
  return getNumberFormatter(4, 4).format(tc);
};

/** Sufijo de pluralización mexicana ("" para 1, "s" para cualquier otro). */
export const pluralS = (n: number): string => (n === 1 ? "" : "s");

/** Formatea días de crédito: null/"" → "—", 0 → "Contado", N → "N días". */
export const formatDiasCredito = (d: number | string | null | undefined): string => {
  const n = toFiniteNumber(d);
  if (n === null) return "—";
  return n === 0 ? "Contado" : `${n} días`;
};

/**
 * Porcentaje entero de `parte` sobre `total` (0-∞), redondeado.
 * Devuelve `null` cuando el total no es positivo (no hay base de comparación).
 * `minimo` sirve para barras de progreso que deben verse aunque el valor sea ~0.
 */
const toFiniteNumber = (v: unknown): number | null => {
  if (v === null || v === undefined) return null;
  if (typeof v === "string" && v.trim() === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export const porcentajeEntero = (
  parte: number | null | undefined,
  total: number | null | undefined,
  options: { minimo?: number } = {},
): number | null => {
  const p = toFiniteNumber(parte);
  const t = toFiniteNumber(total);
  if (p === null || t === null || t <= 0) return null;
  const pct = Math.round((p / t) * 100);
  return options.minimo === undefined ? pct : Math.max(options.minimo, pct);
};

/** Porcentaje entero a partir de una fracción ya calculada (0.35 → 35). */
export const fraccionAPorcentaje = (fraccion: number | null | undefined): number | null => {
  const n = toFiniteNumber(fraccion);
  return n === null ? null : Math.round(n * 100);
};

/** Moneda sin centavos, para tarjetas y resúmenes con poco espacio. */
export const formatCurrencyEntero = (amount: number, currency: string = "MXN"): string =>
  formatCurrency(Math.round(Number.isFinite(amount) ? amount : 0), currency).replace(/\.00$/, "");

/**
 * Ola E · V-14 — porcentaje ya calculado (12.5 → "12.5 %").
 *
 * Antes cada pantalla escribía `${n.toFixed(1)}%` a mano, así que el número de
 * decimales y el espacio antes del `%` variaban de módulo en módulo. Este es el
 * único formateador de porcentajes de la UI.
 *
 * @param valor porcentaje en escala 0-100 (no fracción).
 * @param decimales dígitos después del punto (1 por omisión).
 * @param fallback texto cuando el valor no es un número finito.
 */
export const formatPercent = (
  valor: number | null | undefined,
  decimales = 1,
  fallback = "—",
): string => {
  const n = toFiniteNumber(valor);
  if (n === null) return fallback;
  return `${formatNumber(n, { decimals: decimales })} %`;
};
