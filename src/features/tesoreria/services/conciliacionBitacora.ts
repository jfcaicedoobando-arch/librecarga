/**
 * Helper de bitácora para conciliación bancaria.
 * Extraído de `conciliacion.ts` para respetar el límite de 200 líneas.
 */
import { registrarActividad } from "@/services/bitacora/registrar";

export async function bitacoraImportarMovimientos(
  cuentaBancariaId: string,
  total: number,
  nuevos: number,
  duplicados: number,
  /**
   * MNY: filas que NO se guardaron por un fallo a media importación. Antes se
   * sumaban a `duplicados` y la bitácora reportaba duplicados inexistentes.
   */
  resultado: number | { faltantes: number; vinculados: number } = 0,
): Promise<void> {
  // Conserva callers anteriores que sólo informaban filas pendientes.
  const { faltantes, vinculados } = typeof resultado === "number"
    ? { faltantes: resultado, vinculados: 0 } : resultado;
  await registrarActividad({
    modulo: "tesoreria",
    accion: "Importó movimientos bancarios",
    entidadId: cuentaBancariaId,
    detalles: { total, nuevos, duplicados, faltantes, ...(vinculados > 0 ? { vinculados } : {}) },
  });
}

export async function bitacoraDesconciliarMovimiento(movId: string, reactivar = false): Promise<void> {
  await registrarActividad({
    modulo: "tesoreria",
    accion: reactivar ? "Reactivó movimiento bancario" : "Desconcilió movimiento bancario",
    entidadId: movId,
  });
}

export async function bitacoraIgnorarMovimiento(movId: string, motivo: string): Promise<void> {
  await registrarActividad({
    modulo: "tesoreria",
    accion: "Ignoró movimiento bancario",
    entidadId: movId,
    detalles: { motivo },
  });
}
