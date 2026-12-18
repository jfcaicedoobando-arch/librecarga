import { diasEstadia } from "@/features/almacenaje/domain/calculo";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

export function validateAlmacenaje(v: CotizacionFormValues): string | null {
  if (v.modo !== "Almacenaje" && !v.almacenajeTarifaId) return null;
  if (!v.almacenajeTarifaId) return "Elige una tarifa de almacenaje desde Pricing.";
  if (!v.almacenajeFechaIngreso || !v.almacenajeFechaSalida) return "Captura las fechas de ingreso y salida del almacén.";
  if (!diasEstadia(v.almacenajeFechaIngreso, v.almacenajeFechaSalida)) return "La salida del almacén debe ser igual o posterior al ingreso.";
  if (!Number.isInteger(v.almacenajeCantidad) || v.almacenajeCantidad < 1) return "Captura una cantidad entera de unidades para almacenaje.";
  return null;
}
