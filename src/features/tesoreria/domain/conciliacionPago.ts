import { estadoAuxiliar as estadoOriginal } from "@/lib/domain/estadoAuxiliar";
import type { IndicadoresAuxiliar } from "./conciliacionTypes";

/** Una ausencia de banco no implica conciliación pendiente para efectivo. */
export function esPagoEfectivo(metodo: string | null): boolean {
  return ["efectivo", "01"].includes((metodo ?? "").trim().toLowerCase());
}

export function estadoConciliacionPago(pago: {
  es_ajuste: boolean;
  conciliado: boolean;
  metodo_pago: string | null;
  cuenta_bancaria_id: string | null;
  movimiento_id: string | null;
}): "Conciliado" | "Pendiente" | "No aplica" {
  // El ajuste cancela saldo documental; no representa dinero por conciliar.
  if (pago.es_ajuste) return "No aplica";
  if (pago.conciliado) return "Conciliado";
  if (!pago.cuenta_bancaria_id && !pago.movimiento_id && esPagoEfectivo(pago.metodo_pago)) return "No aplica";
  return "Pendiente";
}

export function abonoProtegido(m?: IndicadoresAuxiliar | null) {
  return Boolean(m?.reintegroConciliado || m?.repAgrupado);
}

/** El vínculo con el extracto se informa por separado, incluso después del cobro. */
export function estadoAuxiliar(m: Parameters<typeof estadoOriginal>[0] & IndicadoresAuxiliar) {
  if (m.reintegroConciliado) return "Reintegro conciliado";
  if (!m.repAgrupado) return estadoOriginal(m);
  return m.repAgrupado.folio ? "Cobrado · REP " + m.repAgrupado.folio : "REP agrupado por confirmar";
}

export function estadoPagoVisible(pago: Parameters<typeof estadoConciliacionPago>[0] & { tipo: string }) {
  const estado = estadoConciliacionPago(pago);
  if (estado === "Conciliado") return "Registrado";
  if (estado === "Pendiente" && pago.tipo === "cobro" && !pago.cuenta_bancaria_id) return "Banco por identificar";
  return estado;
}

export function filtroRegistro(opcion: string) {
  return opcion === "conciliados" ? "Registrados" : opcion;
}

export const etiquetasFiltroAuxiliar = {
  Pendiente: "Sin pago asociado",
  Conciliado: "Registrados o vinculados",
  Ignorado: "Ignorados",
  todos: "Todos",
} as const;

export type EstadoFiltroAuxiliar = keyof typeof etiquetasFiltroAuxiliar;

export function auxiliarVacio(estado: EstadoFiltroAuxiliar) {
  return estado === "todos" ? "No hay movimientos en el auxiliar."
    : `No hay movimientos en el auxiliar con el filtro «${etiquetasFiltroAuxiliar[estado]}».`;
}
