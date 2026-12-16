/**
 * Regla de dominio: pre-llenado de conceptos de venta a partir de costos
 * internos del wizard de cotización. Extraído de `cotizacion.ts` (Power-of-10).
 */
import { CONCEPTOS_CON_IVA_USD } from "@/constants/cotizacionConstants";
import { calcularTotalConIVA, subtotalLinea } from "@/lib/financial/financialUtils";
import { esNoObjetoIva } from "@/lib/financial/tipoIvaSat";
import type { FilaCostoLocal } from "@/features/cotizacion/types";

export interface ConceptoVentaPrellenado {
  origen_costo_id?: string;
  descripcion: string;
  unidad_medida: string;
  cantidad: number;
  precio_unitario: number;
  moneda: "USD" | "MXN";
  aplica_iva: boolean;
  total: number;
  /** Clave SAT heredada del catálogo maestro cuando el paso 2 usó el combobox. */
  clave_sat?: string;
  /**
   * Tratamiento fiscal explícito heredado del catálogo. Se propaga sin pérdida
   * para que `no_objeto` (SAT 01) no se confunda con exento ni con tasa 0.
   */
  tipo_iva?: string;
  /** Tasa IVA específica del producto (0.16, 0, exento). Prevalece sobre `tasaIva`. */
  tasa_iva_aplicada?: number;
  /**
   * Comentarios capturados en la fila de costos. Se propagan al concepto de
   * venta para que aparezcan como subrenglón en el PDF de la cotización.
   */
  notas?: string;
}

function cantidadVenta(c: FilaCostoLocal) {
  // La venta de embarque admite al menos una unidad. Conservar los kg en el
  // costo y en la descripción del servicio, sin facturar un kilo completo.
  if (c.unidad_medida === "kg" && c.cantidad > 0 && c.cantidad < 1) {
    return { descripcion: `${c.concepto} (${c.cantidad} kg)`, unidad_medida: "embarque",
      cantidad: 1, precio_unitario: subtotalLinea(c.cantidad, c.precio_venta) };
  }
  return { descripcion: c.concepto, unidad_medida: c.unidad_medida, cantidad: c.cantidad, precio_unitario: c.precio_venta };
}

/**
 * A partir de las filas de costos internos del wizard, construye los conceptos de venta
 * pre-llenados, separados por moneda.
 *
 * Reglas de IVA (13.291 → 13.292):
 *   - Si la fila trae `tasa_iva_aplicada` (viene del catálogo maestro `catalogo_claves_sat`),
 *     esa tasa manda: `aplica_iva = tasa > 0`, total con IVA usando la tasa del producto.
 *   - Si NO trae metadata del catálogo (fila legacy), se cae al comportamiento previo:
 *     lista blanca `CONCEPTOS_CON_IVA_USD` para USD, IVA general para MXN.
 */
export function buildConceptosFromCostos(
  costosInternos: FilaCostoLocal[],
  tasaIva: number,
): { usd: ConceptoVentaPrellenado[]; mxn: ConceptoVentaPrellenado[] } {
  const usd = costosInternos
    .filter(c => c.moneda === "USD" && c.concepto.trim() && c.precio_venta !== 0)
    .map(c => {
      const tasaProducto = c.tasa_iva_aplicada;
      const desdeCatalogo = tasaProducto !== undefined;
      const deshabilitadoExplicito = c.aplica_iva === false;
      const noObjeto = esNoObjetoIva(c.tipo_iva);
      const tieneIva = !noObjeto && (desdeCatalogo
        ? tasaProducto! > 0
        : !deshabilitadoExplicito && (CONCEPTOS_CON_IVA_USD as readonly string[]).includes(c.concepto));
      const tasaAplicar = desdeCatalogo ? (tasaProducto as number) : tasaIva;
      // BL-12: canon `subtotalLinea` (redondeo currency.js), no float crudo.
      const subtotal = subtotalLinea(c.cantidad, c.precio_venta);
      return {
        origen_costo_id: c.origen_venta_id ?? undefined,
        ...cantidadVenta(c),
        moneda: "USD" as const,
        aplica_iva: tieneIva,
        total: tieneIva ? calcularTotalConIVA(subtotal, tasaAplicar) : subtotal,
        clave_sat: c.clave_sat,
        notas: c.notas,
        // El tratamiento fiscal viaja explícito: `no_objeto` (SAT 01) no se
        // puede reconstruir después a partir de la tasa 0.
        tipo_iva: c.tipo_iva,
        // P2-4 (R5): persistimos la tasa EFECTIVA, no la del catálogo. Antes quedaba
        // `undefined` en filas manuales y el IVA se guardaba como 0 aguas abajo.
        tasa_iva_aplicada: tieneIva ? tasaAplicar : 0,
      };
    });

  const mxn = costosInternos
    .filter(c => c.moneda === "MXN" && c.concepto.trim() && c.precio_venta !== 0)
    .map(c => {
      const tasaProducto = c.tasa_iva_aplicada;
      const desdeCatalogo = tasaProducto !== undefined;
      const deshabilitadoExplicito = c.aplica_iva === false;
      // En MXN el default histórico es IVA general; sólo se apaga si el catálogo o la fila lo marca exento/sin IVA.
      const tieneIva = !esNoObjetoIva(c.tipo_iva) && (desdeCatalogo ? tasaProducto! > 0 : !deshabilitadoExplicito);
      const tasaAplicar = desdeCatalogo ? (tasaProducto as number) : tasaIva;
      // BL-12: canon `subtotalLinea` (redondeo currency.js), no float crudo.
      const subtotal = subtotalLinea(c.cantidad, c.precio_venta);
      return {
        origen_costo_id: c.origen_venta_id ?? undefined,
        ...cantidadVenta(c),
        moneda: "MXN" as const,
        aplica_iva: tieneIva,
        total: tieneIva ? calcularTotalConIVA(subtotal, tasaAplicar) : subtotal,
        clave_sat: c.clave_sat,
        notas: c.notas,
        tipo_iva: c.tipo_iva,
        // P2-4 (R5): persistimos la tasa EFECTIVA, no la del catálogo. Antes quedaba
        // `undefined` en filas manuales y el IVA se guardaba como 0 aguas abajo.
        tasa_iva_aplicada: tieneIva ? tasaAplicar : 0,
      };
    });

  return { usd, mxn };
}
