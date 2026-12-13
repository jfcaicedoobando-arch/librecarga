import { ilikePattern, orIlike } from "@/lib/search/ilike";

/** Relaciones auxiliares para OR entre la operación, su factura y el proveedor.
 * PostgREST filtra los alias y evalúa su existencia antes de contar o paginar.
 */
export const RELACIONES_BUSQUEDA_FACTURA =
  ",por_folio:proveedor_facturas(),por_nombre:proveedor_facturas(proveedor:proveedores!inner())";

export function filtrosBusquedaFactura(camposOperacion: string[], busqueda: string) {
  return {
    folios: orIlike(["folio_interno", "folio_proveedor"], busqueda),
    nombre: ilikePattern(busqueda),
    operacion: [orIlike(camposOperacion, busqueda), "por_folio.not.is.null", "por_nombre.not.is.null"].join(","),
  };
}
