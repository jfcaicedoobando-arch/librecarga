/** Bounded, shared redaction for manually supplied error/span metadata. */
import { scrubPii, scrubUrl } from "./piiScrub.ts";

const PRIVATE_KEYS = new Set(["pass", "auth", "rfc", "curp", "email", "phone", "telefono", "ssn", "ipaddress",
  "taxid", "phonenumber", "pan", "cardnumber", "cvv", "clabe", "iban", "accountnumber",
  "direccion", "domicilio", "address", "billingaddress", "firstname", "lastname", "customername", "contactname",
  "clientenombre", "nombrecliente", "proveedornombre", "nombreproveedor", "nombrereceptor", "nombreemisor",
  "razonsocial", "organizationname", "pgdetails", "pghint"]);
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const MAX_DEPTH = 8;
const MAX_NODES = 1000;

export function isPrivateTelemetryKey(key: string): boolean {
  const normalized = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
  return PRIVATE_KEYS.has(normalized) || /password|secret|token|authorization|cookie|apikey/.test(normalized)
    || /(?:email|rfc|curp)$/.test(normalized);
}

export function scrubTelemetryText(value: string): string {
  // Valid opaque IDs remain useful in metadata; credentials are removed by key.
  if (UUID.test(value)) return value;
  const withoutSecrets = value
    .replace(/\bBearer\s+[^\s,;"']+/gi, "Bearer [REDACTED]")
    .replace(/([?&](?:api[_-]?key|password|secret|(?:access[_-]?|refresh[_-]?)?token|signature)=)[^\s&#"']*/gi, "$1[REDACTED]");
  const isUrl = /^(?:https?:\/\/|\/)/i.test(withoutSecrets);
  return (isUrl ? scrubUrl(withoutSecrets) : scrubPii(withoutSecrets)) ?? "";
}

interface TelemetryDatabaseError {
  code?: unknown;
  message?: unknown;
  expected?: boolean;
  cause?: { code?: unknown; message?: unknown; expected?: boolean };
}

// Only reviewed identifiers survive SQL-message redaction, never free text or amounts.
const POSTGRES_RULES = new Set([
  "LC_CXP_VINCULO_PROVEEDOR", "LC_CXP_VINCULO_MONEDA",
  "LC_CXP_VINCULO_TC_REQUERIDO", "LC_CXP_VINCULO_SOBREASIGNADO",
  "LC_PROFORMA_EMBARQUE_INVALIDO", "LC_EMBARQUE_CERRADO", "LC_CONCEPTOS_AJENOS",
  "LC_MONEDA_VENTA_NO_SOPORTADA", "LC_CONCEPTOS_YA_ASIGNADOS",
  "LC_OVERRIDE_FUERA_DE_SELECCION", "LC_PROFORMA_IVA_OVERRIDE",
  "LC_COT_SIN_COSTOS", "LC_COT_SIN_VENTA", "LC_COT_TC_REQUERIDO",
  "LC_COT_CONTENEDORES_REQUERIDOS", "LC_COT_VENTA_NO_REFLEJADA",
  "LC_COT_VENTA_IMPORTE_INVALIDO", "LC_COT_MONEDA_NO_SOPORTADA",
  "LC_COT_SIN_CLIENTE", "LC_COT_ESTADO_INVALIDO", "LC_TARIFA_REQUIERE_REVALIDACION",
  "LC_PROFORMA_TC_REQUERIDO", "LC_DEMORA_NO_AUTORIZADA",
]);

// registrar_traspaso_bancario usa 22023 para fechas y saldo. El detalle incluye importes.
const TRASPASO_RULES = new Set([
  "LC_TRASPASO_FECHA_REQUERIDA", "LC_TRASPASO_FECHA_FUTURA",
  "LC_TRASPASO_FECHA_ANTERIOR_CORTE", "LC_TRASPASO_SALDO_INSUFICIENTE",
]);

export function postgresTelemetryRule(error: unknown): string | undefined {
  const code = postgresTelemetryCode(error);
  if (code !== "P0001" && code !== "22023") return;
  const value = error as TelemetryDatabaseError;
  const message = value.cause?.message ?? value.message;
  if (typeof message !== "string") return;
  const rule = message.split(":", 1)[0].trim();
  const reviewed = code === "22023" ? TRASPASO_RULES : POSTGRES_RULES;
  return reviewed.has(rule) ? rule : undefined;
}

export function postgresTelemetryCode(error: unknown): string | undefined {
  const value = error as TelemetryDatabaseError | null;
  const code = value?.code ?? value?.cause?.code;
  return typeof code === "string" && /^(?:[A-Z0-9]{5}|PGRST\d{3})$/i.test(code) && /\d/.test(code)
    ? code.toUpperCase()
    : undefined;
}

export function safePostgresTelemetryError(error: unknown): (Error & { code: string }) | undefined {
  const code = postgresTelemetryCode(error);
  if (!code) return;
  const safe = new Error(`Error de base de datos (${code})`);
  const frames = error instanceof Error ? error.stack?.split("\n").filter((line) => /^\s+at\s/.test(line)) : undefined;
  if (frames?.length) safe.stack = [safe.toString(), ...frames].join("\n");
  const source = error as TelemetryDatabaseError;
  return Object.assign(safe, { code, expected: source.expected ?? source.cause?.expected });
}

export function scrubTelemetryData(value: unknown): unknown {
  const ancestors = new WeakSet<object>();
  let visited = 0;
  const walk = (input: unknown, depth: number): unknown => {
    if (++visited > MAX_NODES || depth > MAX_DEPTH) return "[Truncated]";
    if (typeof input === "string") return scrubTelemetryText(input);
    if (typeof input === "bigint") return input.toString();
    if (input instanceof Date) return Number.isNaN(input.getTime()) ? "[Invalid Date]" : input.toISOString();
    if (input === null || typeof input !== "object") return input;
    if (ancestors.has(input)) return "[Circular]";
    ancestors.add(input);
    const out: unknown[] | Record<string, unknown> = Array.isArray(input) ? [] : {};
    for (const key of Object.keys(input)) {
      if (visited >= MAX_NODES) break;
      ++visited;
      const item = (input as Record<string, unknown>)[key];
      const clean = isPrivateTelemetryKey(key) ? "[REDACTED]" : walk(item, depth + 1);
      if (Array.isArray(out)) out.push(clean);
      else out[key] = clean;
    }
    ancestors.delete(input);
    return out;
  };
  return walk(value, 0);
}
