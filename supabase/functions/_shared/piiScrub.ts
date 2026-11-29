/**
 * Helpers de scrub de PII para Sentry (P3).
 * Aplica regex de RFC (mexicano), CURP y email sobre strings arbitrarios
 * y limpia query strings sensibles de URLs. Sin dependencias de Sentry para
 * facilitar testing aislado.
 */

// RFC mexicano persona física (4 letras) o moral (3 letras) + 6 dígitos + 3 alfanum.
const RFC_RE = /\b[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}\b/gi;
// CURP: 18 caracteres con patrón fijo.
const CURP_RE = /\b[A-Z][AEIOUX][A-Z]{2}\d{6}[HM][A-Z]{2}[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d\b/gi;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
// 13.114.17: teléfonos MX en formatos comunes:
//   +52 55 1234 5678 / +521 5512345678 / (55) 1234-5678 / 5512345678
// Conservador: exige al menos 10 dígitos (excluye folios cortos) y delimitadores
// limitados (espacio, guion, paréntesis, punto). Evita matchear cadenas de IDs
// numéricos largos > 13 dígitos requiriendo un boundary final.
const PHONE_MX_RE = /(?:\+?52[\s-]?1?[\s-]?)?(?:\(?\d{2,3}\)?[\s.-]?)\d{3,4}[\s.-]?\d{4}(?!\d)/g;

// 13.114.19: PAN (tarjeta bancaria) — 13 a 19 dígitos con espacios/guiones
// opcionales cada 4. Validamos Luhn para evitar falsos positivos en folios,
// trackings y RFCs numéricos largos. Captura grupo 1 = los dígitos crudos.
const CARD_RE = /\b((?:\d[ -]?){12,18}\d)\b/g;

function luhnValid(digits: string): boolean {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (n < 0 || n > 9) return false;
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum > 0 && sum % 10 === 0;
}

function scrubCards(input: string): string {
  return input.replace(CARD_RE, (match, raw: string) => {
    const digits = raw.replace(/[ -]/g, "");
    if (digits.length < 13 || digits.length > 19) return match;
    return luhnValid(digits) ? "[CARD]" : match;
  });
}

/** Reemplaza RFC/CURP/email/teléfono/PAN por placeholders. Devuelve el mismo string si no aplica. */
export function scrubPii(input: string | undefined | null): string | undefined {
  if (!input) return input ?? undefined;
  const withoutCards = scrubCards(input);
  return withoutCards
    .replace(RFC_RE, "[RFC]")
    .replace(CURP_RE, "[CURP]")
    .replace(EMAIL_RE, "[EMAIL]")
    .replace(PHONE_MX_RE, "[PHONE]");
}


/** Limpia query string: quita pares cuyo nombre coincide con la lista de sensibles. */
const SENSITIVE_QS = new Set([
  "email", "rfc", "token", "access_token", "refresh_token", "curp",
  "apikey", "api_key", "password", "secret", "signature",
]);

/**
 * Segmentos de path que funcionan como credencial de acceso público:
 * tokens de tracking (32 hex, `/tracking/<token>`) y UUIDs
 * (`/portal/proformas/<uuid>`, invites, etc.). Si quedan en logs/Sentry,
 * cualquiera con acceso a observabilidad puede usar el enlace (la proforma
 * hasta permite aceptar/rechazar). Se sustituyen por `[token]`.
 */
const PATH_TOKEN_SEGMENT_RE =
  /^(?:[0-9a-f]{32}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

/** Sustituye por `[token]` los segmentos del path que parecen tokens públicos. */
export function scrubPathTokens(path: string | undefined | null): string | undefined {
  if (!path) return path ?? undefined;
  return path
    .split("/")
    .map((seg) => (PATH_TOKEN_SEGMENT_RE.test(seg) ? "[token]" : seg))
    .join("/");
}

export function scrubUrl(url: string | undefined | null): string | undefined {
  if (!url) return url ?? undefined;
  try {
    const u = new URL(url, "http://x");
    let changed = false;
    for (const key of Array.from(u.searchParams.keys())) {
      if (SENSITIVE_QS.has(key.toLowerCase())) {
        u.searchParams.set(key, "[REDACTED]");
        changed = true;
      }
    }
    // Tokens en segmentos del path (tracking/proformas/unsubscribe), no sólo
    // en la query string.
    const cleanPath = scrubPathTokens(u.pathname);
    if (cleanPath !== undefined && cleanPath !== u.pathname) {
      u.pathname = cleanPath;
      changed = true;
    }
    if (!changed) return scrubPii(url);
    // Conservar el path original (sin host artificial cuando la URL era relativa).
    const isAbsolute = /^https?:\/\//i.test(url);
    // En URLs relativas decodificamos los corchetes para mantener `[REDACTED]`
    // legible (logs/UI). En URLs absolutas conservamos la codificación URL.
    const out = isAbsolute
      ? u.toString()
      : `${u.pathname}${u.search}`.replace(/%5B/gi, "[").replace(/%5D/gi, "]");
    return scrubPii(out);
  } catch {
    return scrubPii(url);
  }
}

/** URLs de la API de datos con payload sensible (RFC, montos, nombres). */
const SENSITIVE_API_RE =
  /\/(?:functions\/v1\/|rest\/v1\/(?:clientes|facturas|proformas|proveedores|conceptos_venta|conceptos_costo|pagos_factura|pagos_proveedor|crm_leads|crm_empresas|crm_contactos|crm_brokers|crm_oportunidades|crm_actividades|crm_cotizaciones|demo_leads|cotizaciones|embarques|profiles|notas_credito|cuentas_bancarias|movimientos_bancarios|anticipos_proveedor|facturas_proveedor|pagos_cxp|rpc\/))/i;

export function isSensitiveApiUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  return SENSITIVE_API_RE.test(url);
}
