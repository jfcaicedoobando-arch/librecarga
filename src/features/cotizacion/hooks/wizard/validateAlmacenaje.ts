import { diasEstadia } from "@/features/almacenaje/domain/calculo";
import { esCantidadAlmacenajeValida } from "@/features/cotizacion/domain/buildCostosAlmacenaje";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

export function validateAlmacenaje(v: CotizacionFormValues): string | null {
  if (v.modo !== "Almacenaje" && !v.almacenajeTarifaId) return null;
  if (!v.almacenajeTarifaId) return "Elige una tarifa de almacenaje desde Pricing.";
  if (!v.almacenajeFechaIngreso || !v.almacenajeFechaSalida) return "Captura las fechas de ingreso y salida del almacén.";
  if (!diasEstadia(v.almacenajeFechaIngreso, v.almacenajeFechaSalida)) return "La salida del almacén debe ser igual o posterior al ingreso.";
  if (!esCantidadAlmacenajeValida(v.almacenajeCantidad)) return "Captura una cantidad mayor a 0 (hasta 3 decimales) para almacenaje.";
  return null;
}
