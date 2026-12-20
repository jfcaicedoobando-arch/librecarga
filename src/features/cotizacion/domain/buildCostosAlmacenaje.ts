import type { CosteoTarifaRecargo } from "@/features/costeo/types";
import { periodosCobro, type PeriodicidadAlmacenaje } from "@/features/almacenaje/domain/calculo";
import { roundMoney } from "@/lib/financial/financialUtils";
import type { FilaCostoLocal } from "@/features/cotizacion/types";
import { ajusteMinimoRecargo, filasDesdeRecargos, monedaRecargo } from "./buildCostosDesdeTarifa";
import { NOTA_AUTO_ALMACENAJE } from "./costosAutoAlmacenaje";

export { NOTA_AUTO_ALMACENAJE };

export interface TarifaAlmacenajeCosteo {
  id: string; flete_base: number; minimo: number | null; moneda: string | null;
  proveedor: string; unidad: string; periodicidad: PeriodicidadAlmacenaje;
}

const ventaSugerida = (costo: number, markup: number) => roundMoney(costo * (1 + (Number.isFinite(markup) && markup >= 0 ? markup : 0)));

export const redondearCantidadAlmacenaje = (n: number): number => Math.round(n * 1000) / 1000;

export const esCantidadAlmacenajeValida = (n: number): boolean =>
  Number.isFinite(n) && n > 0 && Math.abs(n * 1000 - Math.round(n * 1000)) < 1e-6;

/** Costos de estadía, mínimo y recargos; no toca las filas del transporte. */
export function buildCostosAlmacenaje(args: {
  tarifa: TarifaAlmacenajeCosteo; recargos: CosteoTarifaRecargo[];
  markup: number; dias: number; cantidad: number;
}): FilaCostoLocal[] {
  const { tarifa, recargos, markup, dias, cantidad } = args;
  const cantidadValida = Number.isFinite(cantidad) && cantidad > 0 ? redondearCantidadAlmacenaje(cantidad) : 1;
  const periodos = redondearCantidadAlmacenaje(periodosCobro(dias, tarifa.periodicidad) * cantidadValida);
  const moneda = monedaRecargo({ moneda: tarifa.moneda, concepto: "Almacenaje" } as CosteoTarifaRecargo);
  const filas: FilaCostoLocal[] = [];
  if (tarifa.flete_base > 0 && periodos > 0) filas.push({
    concepto: `Almacenaje · ${tarifa.unidad}`, moneda, proveedor: tarifa.proveedor,
    cantidad: periodos, costo_unitario: tarifa.flete_base, precio_venta: ventaSugerida(tarifa.flete_base, markup),
    unidad_medida: tarifa.unidad, aplica_iva: true, notas: NOTA_AUTO_ALMACENAJE, costeo_tarifa_id: tarifa.id,
  });
  const ajuste = ajusteMinimoRecargo(tarifa.minimo, tarifa.flete_base, periodos);
  if (ajuste > 0) filas.push({
    concepto: "Ajuste a mínimo · Almacenaje", moneda, proveedor: tarifa.proveedor,
    cantidad: 1, costo_unitario: ajuste, precio_venta: ventaSugerida(ajuste, markup),
    unidad_medida: "embarque", aplica_iva: true, notas: NOTA_AUTO_ALMACENAJE,
    costeo_tarifa_id: null, costeo_tarifa_recargo_id: null,
  });
  filas.push(...filasDesdeRecargos({
    recargos, tarifaId: tarifa.id, proveedor: tarifa.proveedor,
    qty: cantidadValida, unidad: tarifa.unidad, markup,
  }).map((fila) => ({ ...fila, notas: NOTA_AUTO_ALMACENAJE })));
  return filas;
}
