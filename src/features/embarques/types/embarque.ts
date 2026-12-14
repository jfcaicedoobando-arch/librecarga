/**
 * Aliases de filas y tipos de dominio para Embarque.
 * Reemplaza los re-exports históricos desde `hooks/embarque/useEmbarques.ts`.
 *
 * @deprecated v12.6.0 — Los siguientes campos de `EmbarqueRow` quedaron en modo
 * legacy a partir del refactor "1 embarque ↔ N contenedores":
 *   - `contenedor`, `tipo_contenedor`: ahora viven en `embarque_contenedores`.
 *   - `peso_kg`, `volumen_m3`, `piezas`: totales sincronizados por trigger DB
 *     desde el primer contenedor hijo (orden ASC).
 *
 * No se eliminan todavía porque export, reportes y vistas de listado siguen
 * leyéndolos. Lectura escrita debe hacerse vía `useContenedoresEmbarque` y los
 * servicios en `src/services/embarque/contenedores/`.
 */
import type { Database, Tables } from "@/integrations/supabase/types";

export type EmbarqueRow = Tables<"embarques">;
type FilaListado = Database["public"]["Functions"]["embarques_listado"]["Returns"][number];
export type EmbarqueListadoRow = Pick<EmbarqueRow, Extract<keyof FilaListado, keyof EmbarqueRow>>
  & Pick<FilaListado, "tiene_proforma"> & Partial<Pick<EmbarqueRow, "fecha_llegada_real">>;

export type ConceptoVentaRow = Tables<"conceptos_venta">;
/** Columnas públicas usadas por el wizard y la pestaña de facturación. */
export type ConceptoVentaFacturacion = Pick<ConceptoVentaRow,
  | "id" | "embarque_id" | "descripcion" | "cantidad" | "precio_unitario" | "total" | "moneda"
  | "organization_id" | "created_at" | "estado_facturacion" | "autorizacion_estado" | "proforma_id"
  | "aplica_iva" | "tasa_iva_aplicada" | "tipo_iva" | "contenedor_id" | "evaluacion_fiscal"
  | "tasa_ret_isr" | "monto_ret_isr" | "origen" | "cotizacion_concepto_origen_id"
>;
export type ConceptoCostoRow = Tables<"conceptos_costo">;
export type DocumentoEmbarqueRow = Tables<"documentos_embarque">;
export type NotaEmbarqueRow = Tables<"notas_embarque">;

/** Errores de validación del paso 1 del wizard de embarques. */
export interface EmbarqueValidationErrors {
  modo?: string;
  tipo?: string;
  clienteId?: string;
  incoterm?: string;
  descripcionMercancia?: string;
  tipoCarga?: string;
  pesoKg?: string;
  volumenM3?: string;
  piezas?: string;
  shipper?: string;
  consignatario?: string;
}
