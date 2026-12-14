/**
 * Queries de conceptos venta/costo asociados a un embarque.
 */
import { supabase } from "@/integrations/supabase/client";

import type { ConceptoVentaFacturacion } from "../../types/embarque";

export type ConceptoVentaConTipoIva = ConceptoVentaFacturacion;

const COLS_CONCEPTOS_VENTA =
  // R179-01: `tasa_iva_aplicada` se omitía y el cálculo del modal caía al
  // flag global; el RPC sí usaba la tasa real de la fila y el total
  // confirmado cambiaba al guardar.
  // SAT 01: `tipo_iva` se selecciona para que una fila "No objeto" se hidrate
  // como tal al editar, en vez de degradarse a legacy/exento.
  "id, embarque_id, descripcion, cantidad, precio_unitario, total, moneda, organization_id, created_at, estado_facturacion, autorizacion_estado, proforma_id, aplica_iva, tasa_iva_aplicada, tipo_iva, contenedor_id, evaluacion_fiscal, tasa_ret_isr, monto_ret_isr, origen, cotizacion_concepto_origen_id";

export async function fetchEmbarqueConceptosVenta(embarqueId: string): Promise<ConceptoVentaConTipoIva[]> {
  const { data, error } = await supabase
    .from("conceptos_venta")
    .select(COLS_CONCEPTOS_VENTA)
    .eq("embarque_id", embarqueId)
    // `actualizar_embarque_completo` borra en lógico (deleted_at) los conceptos
    // pendientes que el usuario quitó. Sin este filtro el detalle volvía a
    // mostrarlos y parecía que el guardado no se aplicaba.
    .is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}

export async function fetchEmbarqueConceptosCosto(embarqueId: string) {
  const { data, error } = await supabase
    .from("conceptos_costo")
    .select(
      "id, embarque_id, concepto, monto, moneda, contenedor_id, proveedor_id, proveedor_nombre, estado_liquidacion, fecha_pago, fecha_vencimiento, referencia_pago, organization_id, created_at",
    )
    .eq("embarque_id", embarqueId)
    .is("deleted_at", null);
  if (error) throw error;
  return data ?? [];
}
