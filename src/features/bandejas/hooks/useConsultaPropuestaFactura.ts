import { useQuery } from "@tanstack/react-query";
import { leerPropuestaFacturaBuzon } from "@/features/cxp/services";
import { bandejas } from "../queryKeys";

export type RevisionFacturaBuzon = NonNullable<Awaited<ReturnType<typeof leerPropuestaFacturaBuzon>>["revision"]>;

export function useConsultaPropuestaFactura(id: string, org: string, usuario: string, enabled: boolean) {
  return useQuery({
    queryKey: bandejas.propuestaFactura(org, usuario, id),
    queryFn: () => leerPropuestaFacturaBuzon(id, org),
    enabled, retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: false,
  });
}
