import { useQuery } from "@tanstack/react-query";
import { fetchPagosProgramables } from "@/features/tesoreria/services/pagosProgramados";
import { tesoreria as tesoreriaKeys } from "@/features/tesoreria/queryKeys";

/**
 * B-030: fetch directo de facturas programables sin filtro implícito de estado
 * (antes la RPC `cxp_por_pagar` ocultaba captura/Borrador/por aprobar con fecha).
 */
export function usePagosProgramables() {
  return useQuery({
    queryKey: tesoreriaKeys.pagosProgramables,
    queryFn: fetchPagosProgramables,
    staleTime: 30_000,
  });
}
