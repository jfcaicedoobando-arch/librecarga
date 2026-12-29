import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { leerEstadosRep } from "../services/estadosRep";

export const claveEstadosRep = queryKeys.facturas.estadosRep;

export function useEstadosRep(organizacion: string, factura: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: claveEstadosRep(factura, organizacion),
    queryFn: () => leerEstadosRep(organizacion, factura),
    select: estados => new Map(estados.map(estado => [estado.pago_id, estado])),
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
}
