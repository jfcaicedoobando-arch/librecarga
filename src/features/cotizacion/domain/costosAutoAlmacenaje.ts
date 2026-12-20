/**
 * Helpers puros para reconocer y recalcular filas auto-generadas de almacenaje.
 * Extraído de `costosAutoGenerados.ts` para mantener cada módulo ≤200 líneas.
 */
import type { FilaCostoLocal } from "@/features/cotizacion/types";

export const NOTA_AUTO_ALMACENAJE = "Auto-cargado desde tarifa de almacenaje";

type FilaConNota = Pick<FilaCostoLocal, "notas">;

/** ¿La fila la generó la tarifa de almacenaje vinculada? */
export function esCostoAutoAlmacenaje(fila: FilaConNota): boolean {
  return (fila.notas ?? "").trim() === NOTA_AUTO_ALMACENAJE;
}

/** Firma de las filas automáticas de almacenaje (excluye venta para evitar falsos positivos por markup). */
export function firmaAlmacenajeAuto(filas: FilaCostoLocal[]): string {
  return JSON.stringify(
    filas.filter(esCostoAutoAlmacenaje).map((f) => ({
      c: f.concepto.trim(),
      m: f.moneda,
      p: (f.proveedor ?? "").trim(),
      q: Number(f.cantidad),
      u: Number(f.costo_unitario),
      um: (f.unidad_medida ?? "").trim(),
      t: f.costeo_tarifa_id ?? null,
    })),
  );
}

/** ¿Las filas automáticas de almacenaje ya no corresponden al Paso 1? */
export function almacenajeDesactualizado(
  filasActuales: FilaCostoLocal[],
  filasEsperadas: FilaCostoLocal[],
  almacenajeTarifaId: string | null | undefined,
): boolean {
  const actuales = filasActuales.filter(esCostoAutoAlmacenaje);
  if (actuales.length === 0) return false;
  if (!almacenajeTarifaId) return true;
  if (filasEsperadas.length === 0) return false;
  return firmaAlmacenajeAuto(filasActuales) !== firmaAlmacenajeAuto(filasEsperadas);
}

/** Reemplaza únicamente las filas auto-generadas de almacenaje. */
export function reemplazarCostosAutoAlmacenaje(
  filas: FilaCostoLocal[],
  nuevas: FilaCostoLocal[],
): FilaCostoLocal[] {
  return [...filas.filter((f) => !esCostoAutoAlmacenaje(f)), ...nuevas];
}
