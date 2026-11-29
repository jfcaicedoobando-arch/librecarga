import { hoyMx } from "@/lib/date/mx";

/**
 * Helper puro: ¿el ETD de un embarque ya venció? Compara contra el día
 * comercial vigente en México (`hoyMx()`).
 */
export function etdVencido(etd: string | null): boolean {
  if (!etd) return false;
  const fecha = etd.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return false;
  return fecha < hoyMx();
}
