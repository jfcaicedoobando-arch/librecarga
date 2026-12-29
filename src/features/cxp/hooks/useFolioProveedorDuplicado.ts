import { useQuery } from "@tanstack/react-query";
import { cxp } from "@/features/cxp/queryKeys";
import { useDebouncedValue } from "@/lib/hooks/useDebouncedValue";
import { buscarFacturaDuplicadaFolio } from "@/features/cxp/services";

export function useFolioProveedorDuplicado(org: string, proveedor: string, folio: string, fecha: string) {
  const estable = useDebouncedValue(folio);
  const { data, isError } = useQuery({
    queryKey: cxp.duplicadoFolio(org, proveedor, estable, fecha),
    queryFn: () => buscarFacturaDuplicadaFolio(proveedor, estable, fecha, undefined, org),
    enabled: folio === estable,
    retry: false,
    staleTime: 0,
    gcTime: 0,
  });
  return { data, isError, editando: folio !== estable };
}
