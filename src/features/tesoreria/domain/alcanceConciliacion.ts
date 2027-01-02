import { calendarMonthBoundsIso } from "@/lib/date/dateOnly";
import { formatDate } from "@/lib/formatters";
import type { IndicadoresAuxiliar, MovimientoBBVA } from "./conciliacionTypes";
import { abonoProtegido, type EstadoFiltroAuxiliar } from "./conciliacionPago";

export const alcances = ["mes", "inicio", "historico"] as const;
export const naturalezasAuxiliar = ["ambos", "cargo", "abono"] as const;
export type AlcanceAuxiliar = typeof alcances[number];
export type NaturalezaAuxiliar = typeof naturalezasAuxiliar[number];
type Fila = Pick<MovimientoBBVA, "cargo" | "abono" | "estado_conciliacion"> & IndicadoresAuxiliar;

function estadoPago(m: Fila) {
  return m.reintegroConciliado || m.repAgrupado?.folio ? "Conciliado" : m.estado_conciliacion;
}

export function admiteAsociacion(m: Fila) {
  return m.estado_conciliacion === "Pendiente" && !abonoProtegido(m);
}

export function limitesAuxiliar(alcance: AlcanceAuxiliar, mes: string, apertura?: string | null) {
  const rango = calendarMonthBoundsIso(mes);
  if (alcance === "mes" && rango) return { desde: rango.start, hasta: rango.end };
  if (alcance === "inicio" && apertura) return { desde: apertura };
  return {};
}

export function fechasAuxiliar(rango: { desde?: string; hasta?: string }) {
  if (!rango.desde) return "Todas las fechas";
  if (!rango.hasta) return "Desde el " + formatDate(rango.desde);
  return formatDate(rango.desde) + " al " + formatDate(rango.hasta);
}

export function correspondeAuxiliar(m: Fila, estado: EstadoFiltroAuxiliar, naturaleza: NaturalezaAuxiliar) {
  if (estado !== "todos" && estado !== estadoPago(m)) return false;
  return estado !== "Pendiente" || naturaleza === "ambos" || Number(m[naturaleza]) > 0;
}

/** Sumar centavos sobre todas las páginas del periodo, antes del filtro de estado. */
export function contarAuxiliar(filas: readonly Fila[]) {
  let pendientes = 0, conciliados = 0, ignorados = 0, cargos = 0, abonos = 0;
  for (const m of filas) {
    const estado = estadoPago(m);
    if (estado === "Conciliado") conciliados++;
    if (estado === "Ignorado") ignorados++;
    if (estado !== "Pendiente") continue;
    pendientes++;
    if (Number(m.cargo) > 0) cargos += Math.round(Number(m.cargo) * 100);
    if (Number(m.abono) > 0) abonos += Math.round(Number(m.abono) * 100);
  }
  return {
    total_movimientos: filas.length, pendientes, conciliados, ignorados,
    cargos_pendientes: cargos / 100, abonos_pendientes: abonos / 100,
  };
}
