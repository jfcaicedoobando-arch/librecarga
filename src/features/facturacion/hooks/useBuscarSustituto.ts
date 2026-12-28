import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { buscarSustituto } from "../services/buscarSustituto";

export function useBuscarSustituto(org: string, termino: string) {
  return useQuery({
    queryKey: queryKeys.facturacion.sustitutoRep(org, termino),
    queryFn: () => buscarSustituto(org, termino),
    retry: false, staleTime: 0, gcTime: 0,
  });
}
