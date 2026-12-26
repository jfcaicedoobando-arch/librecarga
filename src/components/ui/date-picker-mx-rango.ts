import { isoToDisplay } from "./date-picker-mx-helpers";

/**
 * Valida que una fecha ISO (`YYYY-MM-DD`, o timestamp ISO normalizado a fecha)
 * cumpla los límites `[min, max]`. Devuelve un mensaje en español mexicano o
 * `null` si la fecha está en rango.
 */
export function validarRangoIso(iso: string, min?: string, max?: string): string | null {
  const fecha = iso.slice(0, 10);
  const minIso = min?.slice(0, 10);
  const maxIso = max?.slice(0, 10);
  const fueraMin = Boolean(minIso && fecha < minIso);
  const fueraMax = Boolean(maxIso && fecha > maxIso);
  if (!fueraMin && !fueraMax) return null;

  const minLabel = minIso ? isoToDisplay(minIso) : "";
  const maxLabel = maxIso ? isoToDisplay(maxIso) : "";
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
