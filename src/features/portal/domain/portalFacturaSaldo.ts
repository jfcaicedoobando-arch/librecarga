import { esEstadoSinSaldo } from "@/lib/financial/saldoFactura";

/** Agregado de saldo que devuelve la RPC del portal. */
export interface PortalResumenSaldo {
  pagado?: number | null;
  notasCredito?: number | null;
  saldo?: number | null;
  liquidada?: boolean | null;
  numPagos?: number | null;
  numNotas?: number | null;
}

export interface PortalSaldoDerivado {
  totalPagado: number | null;
  totalNc: number | null;
  saldo: number | null;
  liquidada: boolean;
  hayMovimientos: boolean;
  /** Las listas visibles están topadas aunque los totales sean completos. */
  listaTruncada: boolean;
}

/**
 * Deriva los importes visibles de una factura del portal a partir del agregado
 * completo en base de datos (defecto 7). Extraído del componente para respetar
 * el límite de complejidad (Power of 10).
 */
export function derivarSaldoPortal(
  resumen: PortalResumenSaldo | null | undefined,
  estadoFactura: string | null | undefined,
  numPagosVisibles: number,
  numNotasVisibles: number,
  limiteRelacionados: number,
): PortalSaldoDerivado {
  const terminal = esEstadoSinSaldo(estadoFactura);
  const num = (v: number | null | undefined): number => v ?? 0;
  return {
    totalPagado: resumen?.pagado ?? null,
    totalNc: resumen?.notasCredito ?? null,
    saldo: terminal ? 0 : resumen?.saldo ?? null,
    liquidada: terminal || num2bool(resumen?.liquidada),
    hayMovimientos: num(resumen?.numPagos) > 0 || num(resumen?.numNotas) > 0,
    listaTruncada:
      numPagosVisibles >= limiteRelacionados || numNotasVisibles >= limiteRelacionados,
  };
}

function num2bool(v: boolean | null | undefined): boolean {
  return v === true;
}

/** La etiqueta histórica no sustituye el saldo de la RPC ni confirma una liquidación. */
export function estadoConSaldoPortal(estado: string, resumen?: PortalResumenSaldo | null): string | null {
  if (estado !== "Pagada" || resumen?.liquidada) return estado;
  if (resumen?.saldo == null) return null;
  return (resumen.pagado ?? 0) > 0 || (resumen.notasCredito ?? 0) > 0 ? "Parcialmente pagada" : "Emitida";
}
