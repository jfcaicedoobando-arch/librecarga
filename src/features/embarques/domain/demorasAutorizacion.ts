/**
 * Demoras que esperan autorización de un administrador. La base de datos marca
 * cada demora nueva como `pendiente`; aquí sólo se reúnen para mostrarlas.
 */
import { formatearDescripcionDemora } from "./demorasBandeja";

export type TipoConceptoDemora = "costo" | "venta";

export interface FilaConAutorizacion {
  id: string;
  autorizacion_estado?: string | null;
  deleted_at?: string | null;
  moneda?: string | null;
  updated_at?: string | null;
  created_at?: string | null;
}

export interface DemoraPendiente {
  id: string;
  tipo: TipoConceptoDemora;
  descripcion: string;
  monto: number;
  moneda: string;
  revision: string;
}

export function esDemoraPendiente(fila: FilaConAutorizacion): boolean {
  return fila.autorizacion_estado === "pendiente" && !fila.deleted_at;
}

export function demorasPendientes(
  costos: Array<FilaConAutorizacion & { concepto?: string | null; monto?: number | null }>,
  ventas: Array<FilaConAutorizacion & { descripcion?: string | null; total?: number | null }>,
): DemoraPendiente[] {
  return [
    ...costos.filter(esDemoraPendiente).map((c) => ({
      id: c.id, tipo: "costo" as const, descripcion: formatearDescripcionDemora(c.concepto),
      monto: Number(c.monto ?? 0), moneda: c.moneda ?? "MXN", revision: c.updated_at ?? c.created_at ?? "",
    })),
    ...ventas.filter(esDemoraPendiente).map((v) => ({
      id: v.id, tipo: "venta" as const, descripcion: formatearDescripcionDemora(v.descripcion),
      monto: Number(v.total ?? 0), moneda: v.moneda ?? "MXN", revision: v.updated_at ?? v.created_at ?? "",
    })),
  ];
}

export const MOTIVO_RECHAZO_MIN = 5;
export const MOTIVO_RECHAZO_MAX = 500;

export function motivoRechazoValido(motivo: string): boolean {
  const largo = motivo.trim().length;
  return largo >= MOTIVO_RECHAZO_MIN && largo <= MOTIVO_RECHAZO_MAX;
}
