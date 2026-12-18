import { useQuery } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { cotizaciones } from "../../queryKeys";
import { leerTarifaAlmacenaje } from "../../services/prefillAlmacenaje";

export function useTarifaAlmacenaje(tarifaId: string | null) {
  const { organizationId } = useOrgActiva();
  return useQuery({
    queryKey: cotizaciones.tarifaAlmacenaje(organizationId, tarifaId),
    enabled: Boolean(organizationId && tarifaId),
    queryFn: () => organizationId && tarifaId ? leerTarifaAlmacenaje(organizationId, tarifaId) : null,
  });
}
