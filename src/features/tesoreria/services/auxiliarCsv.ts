import { toCsv } from "@/lib/csv/serializeCsv";
import type { MovimientoBBVA } from "../domain/conciliacionTypes";
import { estadoAuxiliar } from "../domain/conciliacionPago";

export function auxiliarCsv(movs: readonly MovimientoBBVA[], moneda: string, fechas: string) {
  return toCsv(
    ["Periodo", "Fecha", "Concepto", "Referencia", "Moneda", "Cargo", "Abono", "Estado", "Movimiento"],
    movs.map(m => [fechas, m.fecha, m.concepto ?? "", m.referencia ?? "", moneda,
      Number(m.cargo).toFixed(2), Number(m.abono).toFixed(2), estadoAuxiliar(m), m.id]),
  );
}
