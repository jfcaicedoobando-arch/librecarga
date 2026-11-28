/**
 * Persistencia del borrador del wizard de cotización (lectura/escritura en
 * localStorage). Extraído de `useCotizacionDraftAutosave.ts` (v13.342.0) para
 * respetar el límite de 200 líneas por archivo: aquí vive el formato del draft
 * y su validación; el hook sólo orquesta el debounce.
 */
import { safeLocalStorage } from "@/lib/browserStorage";
import type { CotizacionFormValues } from "@/features/cotizacion/domain/mappers/cotizacionForm";
import { leerSnapshotVentasBorrador } from "./cotizacionDraftVentas";
import type { StoredDraft } from "../../domain/cotizacionDraft";
import type { FilaCostoLocal } from "@/features/cotizacion/types";

const DRAFT_TTL_MS = 24 * 60 * 60 * 1000; // 24 h
/** VF-17: tolerancia de sesgo de reloj; un savedAt más allá es inválido. */
const CLOCK_SKEW_MS = 5 * 60 * 1000; // 5 min
export const DEBOUNCE_MS = 800;

/**
 * EC-6: la clave incluye la organización activa. Un super admin o un usuario
 * con varias membresías cambiaba de tenant y el wizard le ofrecía restaurar el
 * borrador capturado en la organización anterior (fuga cross-tenant).
 */
import { DRAFT_KEY_PREFIX } from "@/lib/auth/clearSessionDrafts";
export { clearAllDrafts } from "@/lib/auth/clearSessionDrafts";
export const draftKey = (userId: string, organizationId?: string | null): string =>
  `${DRAFT_KEY_PREFIX}${organizationId || "sin-org"}:${userId || "anon"}`;

export type { StoredDraft } from "../../domain/cotizacionDraft";

/** Campos `Date` del form que se pierden al pasar por JSON.stringify. */
const DATE_FIELDS: readonly (keyof CotizacionFormValues)[] = ["validezPropuesta"];

function reviveDateFields(values: CotizacionFormValues): void {
  // SAFE-CAST: rehidratación local de fechas serializadas a JSON en el draft (ver mem://principles/safe-cast).
  const bag = values as unknown as Record<string, unknown>;
  for (const key of DATE_FIELDS) {
    const raw = bag[key as string];
    if (typeof raw === "string") {
      const d = new Date(raw);
      if (!Number.isNaN(d.getTime())) bag[key as string] = d;
    }
  }
}

interface RawDraftShape {
  savedAt?: unknown;
  version?: unknown;
  values?: CotizacionFormValues;
  cotizacionId?: unknown;
  updatedAt?: unknown;
  currentStep?: unknown;
  costosInternos?: unknown;
  tabId?: unknown;
  userId?: unknown;
  organizationId?: unknown;
  conceptosUSD?: unknown;
  conceptosMXN?: unknown;
  tipoCambioUsd?: unknown;
  costosSincronizados?: unknown;
}

/** El archivo MSDS nunca sobrevive a `JSON.stringify`; siempre se avisa. */
const AVISO_MSDS = "El archivo MSDS adjunto (si lo había) — vuelve a adjuntarlo";

/** Valida shape mínimo y versión soportada del JSON crudo del draft. */
function leerBag(raw: string): RawDraftShape | null {
  const parsedUnknown: unknown = JSON.parse(raw);
  if (!parsedUnknown || typeof parsedUnknown !== "object") return null;
  const bag = parsedUnknown as RawDraftShape;
  if (typeof bag.savedAt !== "number") return null;
  // v1/v2: form; v3: paso/costos; v4: ventas/TC con identidad explícita.
  if (bag.version !== 1 && bag.version !== 2 && bag.version !== 3 && bag.version !== 4) return null;
  return bag;
}

/**
 * VF-17: frescura del borrador — inválido si expiró (>24 h) o si su timestamp
 * está en el futuro más allá del sesgo de reloj (TZ/reloj desajustado generaba
 * prompts fantasma de "guardado hace 2 min" en una sesión nueva).
 */
function esFresco(savedAt: number): boolean {
  const ahora = Date.now();
  return ahora - savedAt <= DRAFT_TTL_MS && savedAt <= ahora + CLOCK_SKEW_MS;
}

function avisosNoRestaurado(version: unknown): string[] {
  const noRestaurado: string[] = [AVISO_MSDS];
  if (version !== 4) noRestaurado.push("Las ventas e impuestos locales y el tipo de cambio no se guardaban en este borrador; revisa el Paso 3");
  if (version !== 3 && version !== 4) {
    noRestaurado.push("El paso del asistente en el que ibas — se reinicia en el Paso 1");
    noRestaurado.push("Los costos internos capturados — tendrás que volver a agregarlos");
  }
  return noRestaurado;
}

function normalizarPaso(raw: unknown): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= 4 ? raw : 1;
}
function normalizarCamposLegacy(bag: RawDraftShape) {
  return {
    cotizacionId: typeof bag.cotizacionId === "string" ? bag.cotizacionId : null,
    updatedAt: typeof bag.updatedAt === "string" ? bag.updatedAt : null,
    currentStep: normalizarPaso(bag.currentStep),
    // SAFE-CAST: compatibilidad con costos de borradores previos a v4.
    costosInternos: Array.isArray(bag.costosInternos) ? bag.costosInternos as FilaCostoLocal[] : [],
    tabId: typeof bag.tabId === "string" ? bag.tabId : undefined,
  };
}

export function loadDraft(userId: string, organizationId?: string | null): StoredDraft | null {
  const raw = safeLocalStorage.getItem(draftKey(userId, organizationId));
  if (!raw) return null;
  try {
    const bag = leerBag(raw);
    if (!bag) return null;
    const savedAtNum = bag.savedAt as number;
    if (!esFresco(savedAtNum)) {
      safeLocalStorage.removeItem(draftKey(userId, organizationId));
      return null;
    }

    if (!bag.values || typeof bag.values !== "object" || Array.isArray(bag.values)) return null;
    const snapshot = bag.version === 4 ? leerSnapshotVentasBorrador(bag, userId, organizationId) : undefined;
    if (snapshot === null) return null;
    const parsed: StoredDraft = {
      ...normalizarCamposLegacy(bag),
      version: bag.version === 4 ? 4 : 3,
      savedAt: savedAtNum,
      values: bag.values,
      noRestaurado: avisosNoRestaurado(bag.version),
      ...snapshot,
    };
    reviveDateFields(parsed.values);
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraft(userId: string, organizationId?: string | null): void {
  safeLocalStorage.removeItem(draftKey(userId, organizationId));
}
