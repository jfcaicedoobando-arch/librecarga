import { isoToDisplay } from "./date-picker-mx-helpers";

/**
 * Valida que una fecha ISO (`YYYY-MM-DD`) cumpla los límites `[min, max]`.
 * Devuelve un mensaje en español mexicano o `null` si la fecha está en rango.
 */
export function validarRangoIso(iso: string, min?: string, max?: string): string | null {
  const fueraMin = Boolean(min && iso < min);
  const fueraMax = Boolean(max && iso > max);
  if (!fueraMin && !fueraMax) return null;

  const minLabel = min ? isoToDisplay(min) : "";
  const maxLabel = max ? isoToDisplay(max) : "";
  if (minLabel && maxLabel) {
    return `La fecha debe estar entre el ${minLabel} y el ${maxLabel}.`;
  }
  if (fueraMin && minLabel) {
    return `La fecha debe ser igual o posterior al ${minLabel}.`;
  }
  if (fueraMax && maxLabel) {
    return `La fecha debe ser igual o anterior al ${maxLabel}.`;
  }
  return null;
}
