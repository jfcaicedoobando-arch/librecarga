import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { fetchHandoverProveedores } from "../services/handover";
import { puedeVerHandover } from "../domain/handoverVisibilidad";
import { cotizaciones } from "../queryKeys";
import type { CotizacionRow } from "../types";

/** Los agentes son de la empresa activa; las navieras son catálogo global. */
export function useHandoverProveedores(
  cotizacion: Pick<CotizacionRow, "organization_id" | "agente_id" | "naviera_id"> & { id?: string; modo?: string | null },
  tieneHandover: boolean,
) {
  const { effectiveRole } = useAuth();
  const { organizationId } = useOrganization();
  const enabled = tieneHandover && puedeVerHandover(effectiveRole, organizationId, cotizacion.organization_id);
  const costosId = cotizacion.modo && cotizacion.modo !== "Marítimo" ? cotizacion.id : undefined;
  return useQuery({
    queryKey: [...cotizaciones.handoverProveedores(organizationId, cotizacion.agente_id ?? null, cotizacion.naviera_id ?? null), costosId ?? null],
    enabled,
    queryFn: () => enabled && organizationId
      ? fetchHandoverProveedores(organizationId, cotizacion.agente_id, cotizacion.naviera_id, costosId)
      : Promise.resolve(null),
  });
}
