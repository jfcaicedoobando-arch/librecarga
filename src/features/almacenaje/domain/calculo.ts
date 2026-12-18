import { diffDiasCivilUtc } from "@/lib/date/dateOnly";
import { multiplyMoney } from "@/lib/financial/financialUtils";

export const PERIODICIDADES_ALMACENAJE = ["Diaria", "Semanal", "Mensual"] as const;
export const UNIDADES_ALMACENAJE = ["Tarima", "m²", "m³", "Servicio"] as const;
export type PeriodicidadAlmacenaje = (typeof PERIODICIDADES_ALMACENAJE)[number];

const FECHA_CIVIL = /^\d{4}-\d{2}-\d{2}$/;

export function diasEstadia(ingreso: string, salida: string): number {
  if (!FECHA_CIVIL.test(ingreso) || !FECHA_CIVIL.test(salida)) return 0;
  const dias = diffDiasCivilUtc(ingreso, salida) + 1;
  return Number.isFinite(dias) && dias > 0 ? dias : 0;
}

export function periodosCobro(dias: number, periodicidad: PeriodicidadAlmacenaje): number {
  if (!Number.isInteger(dias) || dias <= 0) return 0;
  const duracion = periodicidad === "Diaria" ? 1 : periodicidad === "Semanal" ? 7 : 30;
  return Math.ceil(dias / duracion);
}

export function totalEstadia(params: {
  dias: number;
  periodicidad: PeriodicidadAlmacenaje;
  cantidadUnidades: number;
  tarifa: number;
  minimo?: number | null;
}): number {
  const periodos = periodosCobro(params.dias, params.periodicidad);
  if (!periodos || params.cantidadUnidades <= 0 || params.tarifa < 0) return 0;
  return Math.max(params.minimo ?? 0, multiplyMoney(periodos * params.cantidadUnidades, params.tarifa));
}
