import type { Json } from "@/integrations/supabase/types";

/** Contrato de concepto de cotización usado por cálculos puros y el feature. */
export interface ConceptoVentaCotizacion {
  /** Exact cost lineage; absent means manually captured/legacy, never discard automatically. */
  origen_costo_id?: string;
  /** Clave SAT heredada del catálogo/costo; también viaja en borradores locales. */
  clave_sat?: string;
  /** Identificador estable cuando el concepto viene de una tabla (opcional en jsonb). */
  id?: string;
  descripcion: string;
  unidad_medida: string;
  cantidad: number;
  precio_unitario: number;
  moneda: string;
  total: number;
  aplica_iva: boolean;
  /**
   * Tasa de IVA explícita de la fila (0 / 0.08 / 0.16). Cuando está presente
   * tiene prioridad sobre el flag `aplica_iva` al calcular totales y payloads.
   * Opcional para soportar cotizaciones legacy persistidas en jsonb.
   */
  tasa_iva_aplicada?: number;
  /**
   * Tratamiento fiscal explícito del renglón heredado del catálogo de
   * productos y servicios. Incluye `no_objeto` (SAT ObjetoImp 01), que NO se
   * puede derivar de `aplica_iva`/`tasa_iva_aplicada`. Ausente en cotizaciones
   * legacy: ahí se sigue resolviendo por tasa/flag.
   */
  tipo_iva?: string;
  /** Sólo en edición, se resuelve antes de guardar la venta. */
  iva_previo?: string;
  evaluacion_fiscal?: Json;
  tasa_ret_isr?: number | null;
  monto_ret_isr?: number | null;
  tasa_ret_iva?: number | null;
  notas?: string;
}
