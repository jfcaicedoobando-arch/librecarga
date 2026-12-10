/**
 * Handover diferido por tarifa que aún no inicia: la cotización se acepta,
 * pero el paso a operación es manual desde el inicio de la tarifa.
 */
export type ColorBanderaHandover = "amarillo" | "verde";

/** Amarillo antes de la fecha estimada del comercial; verde al llegar a ella. */
export function colorBanderaHandover(fechaEstimada: string, hoy: string): ColorBanderaHandover {
  return fechaEstimada.slice(0, 10) <= hoy ? "verde" : "amarillo";
}

/** La tarifa ya inicia (o no tiene inicio) en la fecha de negocio. */
export function tarifaYaInicia(inicio: string | null | undefined, hoy: string): boolean {
  return !inicio || inicio.slice(0, 10) <= hoy;
}

/** La fecha estimada no puede ser anterior al inicio de la tarifa. */
export function fechaEstimadaValida(fecha: string, inicio: string | null | undefined): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  return !inicio || fecha >= inicio.slice(0, 10);
}
