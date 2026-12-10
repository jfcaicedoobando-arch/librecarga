import { supabase } from "@/integrations/supabase/client";
import { leerTodasLasPaginas } from "@/lib/supabase/paginado";
import { unwrap } from "@/lib/supabase/response";
import type { MovimientoParseado } from "@/features/tesoreria/domain/import/bbva";
import { claveMovimientoBbva, huellaHistoricaBbva, PREFIJO_HUELLA_BBVA } from "@/features/tesoreria/domain/import/bbva.huella";

const LOTE = 500;
const ES_HUELLA_HISTORICA = /^[0-9a-f]{40}$/;

export async function leerDuplicadosImportacion(cuentaId: string, movimientos: MovimientoParseado[]) {
  const duplicados = new Set<string>();
  const hashes = [...new Set(movimientos.map((m) => m.hash_dedupe))];
  for (let inicio = 0; inicio < hashes.length; inicio += LOTE) {
    const filas = await unwrap(supabase.from("bbva_movimientos").select("hash_dedupe")
      .eq("cuenta_bancaria_id", cuentaId).is("deleted_at", null)
      .in("hash_dedupe", hashes.slice(inicio, inicio + LOTE)));
    for (const fila of filas) duplicados.add(fila.hash_dedupe);
  }
  const restantes = movimientos.filter((m) => m.hash_dedupe.startsWith(PREFIJO_HUELLA_BBVA) && !duplicados.has(m.hash_dedupe));
  if (restantes.length) await identificarDuplicadosHistoricos(cuentaId, restantes, duplicados);
  return duplicados;
}

async function identificarDuplicadosHistoricos(cuentaId: string, movimientos: MovimientoParseado[], duplicados: Set<string>) {
  const fechas = [...new Set(movimientos.map((m) => m.fecha))];
  const ocurrencias = new Map<string, number>();
  const espejosLegados = new Map<string, string>();
  for (let inicio = 0; inicio < fechas.length; inicio += LOTE) {
    const dias = fechas.slice(inicio, inicio + LOTE);
    const filas = await leerTodasLasPaginas("tesoreria.duplicadosHistoricos", (desde, hasta) =>
      supabase.from("bbva_movimientos").select("fecha,concepto,referencia,cargo,abono,hash_dedupe,pago_factura_id")
        .eq("cuenta_bancaria_id", cuentaId).is("deleted_at", null).in("fecha", dias)
        .or("concepto.like.*|*,referencia.like.*|*").order("id").range(desde, hasta));
    for (const fila of filas) {
      if (!ES_HUELLA_HISTORICA.test(fila.hash_dedupe)) continue;
      const clave = claveMovimientoBbva(fila);
      ocurrencias.set(clave, (ocurrencias.get(clave) ?? 0) + 1);
      if (fila.pago_factura_id) espejosLegados.set(fila.hash_dedupe, clave);
    }
  }
  for (const movimiento of movimientos) {
    const clave = claveMovimientoBbva(movimiento);
    const disponibles = ocurrencias.get(clave) ?? 0;
    if (disponibles) {
      duplicados.add(movimiento.hash_dedupe);
      ocurrencias.set(clave, disponibles - 1);
    } else if (espejosLegados.size && (!movimiento.referencia || !movimiento.concepto)) {
      // Versiones anteriores podían conservar el texto interno en un campo
      // vacío del banco al absorber un cobro. La huella sola no decide ese caso.
      const espejo = espejosLegados.get(await huellaHistoricaBbva(movimiento));
      if (espejo && espejo !== clave) {
        throw new Error("El archivo coincide con un cobro conciliado antiguo cuyos datos originales no se pueden comprobar. Revisa ese movimiento en la cuenta antes de importar.");
      }
    }
  }
}
