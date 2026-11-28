import type { CotizacionFormValues } from "./mappers/cotizacionForm";
import type { ConceptoVentaCotizacion, FilaCostoLocal } from "../types";

export interface StoredDraft {
  version: 3 | 4;
  userId?: string;
  organizationId?: string | null;
  conceptosUSD?: ConceptoVentaCotizacion[];
  conceptosMXN?: ConceptoVentaCotizacion[];
  tipoCambioUsd?: number | null;
  costosSincronizados?: FilaCostoLocal[];
  savedAt: number;
  /** B-003 (v13.320.32): sin esto, recargar el wizard tras paso 1 duplicaba
   *  la cotización — el `cotizacionId` vivía sólo en memoria React. */
  cotizacionId: string | null;
  /**
   * v13.823.69: sello (`cotizaciones.updated_at`) vigente cuando se autoguardó
   * el borrador. Al restaurar se compara contra el sello canónico del servidor:
   * si cambió, hay conflicto y no se guarda encima. Ausente en drafts legacy
   * (si tienen id pero no sello se exige abrir la versión servidor).
   */
  updatedAt?: string | null;
  values: CotizacionFormValues;
  /** Q-12: paso del wizard en el que estaba el usuario al autoguardar. */
  currentStep: number;
  /** Q-12: filas de costos internos (P&L) capturadas en el paso 2. */
  costosInternos: FilaCostoLocal[];
  /** Etiquetas de lo que NO se pudo restaurar (drafts legacy sin estos campos,
   *  o el archivo MSDS que nunca se persiste por no ser serializable). */
  noRestaurado: string[];
  /** M-12 (v14-2): identificador de la pestaña que escribió el borrador.
   *  Sirve para detectar que OTRA pestaña sobrescribió el draft (evento
   *  `storage`) y avisar en vez de perder captura en silencio. Ausente en
   *  drafts legacy (se tratan como de otra pestaña desconocida). */
  tabId?: string;
}

export function construirSnapshotCotizacion(
  datos: Omit<StoredDraft, "version" | "noRestaurado">,
): StoredDraft {
  return {
    ...datos,
    version: 4,
    cotizacionId: datos.values.pricingVinculoPendienteId ?? datos.cotizacionId,
    conceptosUSD: datos.conceptosUSD ?? [],
    conceptosMXN: datos.conceptosMXN ?? [],
    costosSincronizados: datos.costosSincronizados ?? datos.costosInternos,
    noRestaurado: [],
  };
}
