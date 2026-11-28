/**
 * Construye una fila de costo interno (P&L) a partir del bloque "Flete LCL
 * manual" capturado en el paso 1 del wizard (`lclFleteManual`).
 *
 * Es el equivalente LCL de `buildCostosDesdeTarifa`: evita que el ejecutivo
 * tenga que re-teclear en el paso 2 el flete que ya capturó en el paso 1.
 *
 * Sin I/O ni dependencias de UI. 100% testeable.
 */
import type { FilaCostoLocal, LclFleteManual } from "@/features/cotizacion/types";
import type { DimensionLCL } from "@/features/cotizacion/types/core";
import {
  calcularFleteVentaLCL,
  calcularTotalesLcl,
} from "@/features/cotizacion/utils/calcularWMLcl";
import { roundMoney } from "@/lib/financial/financialUtils";
import { formatUSD } from "@/lib/formatters";
import { NOTA_AUTO_FLETE_LCL } from "./costosAutoGenerados";


export interface BuildCostosLCLManualArgs {
  lclFleteManual: LclFleteManual | undefined | null;
  dimensiones: DimensionLCL[] | undefined;
  pesoKg: number | undefined;
  /** Nombre del consolidador (si se conoce). Fallback: cadena vacía. */
  consolidadorNombre?: string | null;
  /** B-075: markup decimal aplicado a la venta (0.15 = 15%), igual que FCL. */
  markup?: number;
}

/**
 * Devuelve una fila USD con el flete LCL, o `[]` si no hay datos suficientes.
 * La fila es un servicio único con el costo W/M y la venta total, incluido
 * el mínimo cuando corresponda. La nota conserva el desglose del paso 1.
 */
export function buildCostosLCLManual({
  lclFleteManual,
  dimensiones,
  pesoKg,
  consolidadorNombre,
  markup,
}: BuildCostosLCLManualArgs): FilaCostoLocal[] {
  const manual = lclFleteManual;
  if (!manual) return [];

  const tarifaWM = Number(manual.tarifaWM ?? 0);
  const minimo = Number(manual.minimo ?? 0);
  if (!(tarifaWM > 0) && !(minimo > 0)) return [];

  const { wmFacturable } = calcularTotalesLcl(dimensiones, pesoKg);
  if (!(wmFacturable > 0)) return [];

  // El flete marítimo LCL se cotiza como UN servicio único (cantidad = 1).
  // El desglose W/M vive en el paso 1 y queda documentado en `notas`.
  const costoTotal = roundMoney(Math.max(wmFacturable * tarifaWM, minimo));
  const ventaTotal = calcularFleteVentaLCL(wmFacturable, tarifaWM, minimo, markup);
  const aplicaMinimo = tarifaWM * wmFacturable < minimo;

  const detalleWm = `W/M facturable ${wmFacturable} @ ${formatUSD(tarifaWM)}`;
  const nota = aplicaMinimo
    ? `${NOTA_AUTO_FLETE_LCL} — ${detalleWm} (aplica mínimo ${formatUSD(minimo)})`
    : `${NOTA_AUTO_FLETE_LCL} — ${detalleWm}`;


  return [
    {
      concepto: "Flete marítimo LCL",
      moneda: "USD",
      proveedor: consolidadorNombre ?? "",
      cantidad: 1,
      costo_unitario: costoTotal,
      precio_venta: ventaTotal,
      unidad_medida: "Servicio",
      aplica_iva: false,
      notas: nota,
    },
  ];
}
