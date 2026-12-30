/**
 * Transiciones de estado de un movimiento bancario (desconciliar / ignorar).
 * Extraído de `conciliacion.ts` para respetar el límite de 200 líneas.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabase/response";
import { mapConciliacionError, MovimientoVinculoError } from "./conciliacionErrors";
import {
  bitacoraDesconciliarMovimiento,
  bitacoraIgnorarMovimiento,
} from "./conciliacionBitacora";

export async function desconciliarMovimiento(movId: string, reactivar = false) {
  const tabla = supabase.from("bbva_movimientos");
  const cambio = reactivar
    ? tabla.update({ estado_conciliacion: "Pendiente" })
      .eq("estado_conciliacion", "Ignorado")
      .is("pago_factura_id", null).is("pago_factura_lote_id", null)
      .is("pago_proveedor_id", null).is("pago_proveedor_lote_id", null)
      .is("anticipo_proveedor_id", null).is("traspaso_id", null)
    : tabla
      // MNY-02: hay que limpiar TODOS los vínculos bancarios. Antes sólo se
      // borraban los dos individuales, así que un movimiento que volvía a
      // Pendiente seguía apuntando al lote o al anticipo anterior.
      .update({
        pago_factura_id: null,
        pago_factura_lote_id: null,
        pago_proveedor_id: null,
        pago_proveedor_lote_id: null,
        anticipo_proveedor_id: null,
        estado_conciliacion: "Pendiente",
        conciliado_por: null,
        conciliado_at: null,
      })
      .eq("estado_conciliacion", "Conciliado");
  const filas = await unwrap(cambio.eq("id", movId).is("deleted_at", null).select("id"));
  if (filas?.length !== 1) throw new MovimientoVinculoError("LC_MOVIMIENTO_TRANSICION_INVALIDA",
    "El apunte cambió o conserva vínculos. Vuelve a consultarlo antes de continuar.");
  await bitacoraDesconciliarMovimiento(movId, reactivar);
}

export async function ignorarMovimiento(movId: string, motivo: string) {
  // N4: la BD sólo permite Pendiente → Ignorado. Si el movimiento ya está
  // conciliado hay que desconciliarlo primero; el error se traduce a dominio.
  const { error } = await supabase
    .from("bbva_movimientos")
    .update({ estado_conciliacion: "Ignorado", motivo_ignorar: motivo })
    .eq("id", movId)
    .is("deleted_at", null);
  if (error) {
    if (error.message?.includes("LC_MOVIMIENTO_TRANSICION_INVALIDA")) {
      throw new MovimientoVinculoError(
        "LC_MOVIMIENTO_TRANSICION_INVALIDA",
        "Este movimiento ya está conciliado. Desconcílialo antes de marcarlo como ignorado.",
      );
    }
    mapConciliacionError(error);
  }
  await bitacoraIgnorarMovimiento(movId, motivo);
}
