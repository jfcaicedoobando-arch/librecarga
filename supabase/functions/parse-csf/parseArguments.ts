/**
 * Validación de esquema, longitud y normalización para los argumentos JSON
 * devueltos por el tool-call `extraer_datos_csf` en `parse-csf`.
 * Aislado del handler para pruebas unitarias directas sin red ni Deno HTTP.
 */

export const MAX_CSF_ARGUMENTS_CHARS = 32_768;

export interface CsfParsedData {
  nombre: string;
  rfc: string;
  cp: string;
  direccion: string;
  ciudad: string;
  estado: string;
  regimen_fiscal: string;
}

const CSF_FIELDS: readonly (keyof CsfParsedData)[] = [
  "nombre",
  "rfc",
  "cp",
  "direccion",
  "ciudad",
  "estado",
  "regimen_fiscal",
];

function cleanText(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function normalizeRfcField(value: unknown): string {
  return cleanText(value, 32)
    .replace(/[\s-]+/g, "")
    .toUpperCase();
}

function normalizeCpField(value: unknown): string {
  const raw = cleanText(value, 32);
  if (!raw) return "";
  return raw.replace(/^C\.?\s*P\.?\s*:?\s*/i, "");
}

function normalizeRegimenField(value: unknown): string {
  const raw = cleanText(value, 120);
  if (!raw) return "";
  return /\b(\d{3})\b/.exec(raw)?.[1] ?? "";
}

/**
 * Parsea y valida los argumentos del tool-call de `parse-csf`.
 * Devuelve `null` si exceden el límite de tamaño, no son JSON válido,
 * no representan un objeto plano o contienen tipos incompatibles con el esquema.
 */
export function parseCsfArguments(raw: unknown): CsfParsedData | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > MAX_CSF_ARGUMENTS_CHARS) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  for (const field of CSF_FIELDS) {
    const val = record[field];
    if (val !== undefined && val !== null && typeof val !== "string") {
      return null;
    }
  }

  if (!CSF_FIELDS.some((field) => typeof record[field] === "string")) {
    return null;
  }

  return normalizeRecord(record);
}

function normalizeRecord(record: Record<string, unknown>): CsfParsedData | null {
  // Como en nuevoClienteValidators, no convertir un dato inválido en otro
  // aparentemente válido truncando caracteres ni perdiendo ceros iniciales.
  const rfc = normalizeRfcField(record.rfc);
  const cp = normalizeCpField(record.cp);
  if (rfc && !/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/.test(rfc)) return null;
  if (cp && !/^\d{5}$/.test(cp)) return null;
  return {
    nombre: cleanText(record.nombre, 300),
    rfc,
    cp,
    direccion: cleanText(record.direccion, 500),
    ciudad: cleanText(record.ciudad, 150),
    estado: cleanText(record.estado, 100),
    regimen_fiscal: normalizeRegimenField(record.regimen_fiscal),
  };
}
