/**
 * useConceptosFactura — lista de conceptos actuales de una factura.
 * Reactiva a mutaciones en `conceptos_factura` invalidando la key.
 */
import { useQuery } from "@tanstack/react-query";
import { facturacion } from "@/features/facturacion/queryKeys";
import { fetchConceptosFactura, type ConceptoFacturaRow } from "@/features/facturacion/services/conceptosFacturaCrud";

export const conceptosFacturaKey = facturacion.conceptosFactura;

export function useConceptosFactura(facturaId: string | undefined) {
  return useQuery<ConceptoFacturaRow[]>({
    queryKey: facturacion.conceptosFactura(facturaId),
    enabled: !!facturaId,
    queryFn: () => fetchConceptosFactura(facturaId!),
  });
}
