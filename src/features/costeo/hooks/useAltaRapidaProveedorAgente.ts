import { useMutation, useQueryClient } from "@tanstack/react-query";
import { insertProveedor } from "@/features/proveedor/services/proveedoresCrud";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";

interface UseAltaRapidaParams {
  onSuccess: (prov: { id: string; nombre: string; pais: string | null }) => void;
}

export function useAltaRapidaProveedorAgente({ onSuccess }: UseAltaRapidaParams) {
  const { organizationId } = useOrgActiva();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (input: { nombre: string; pais: string; origen: "Extranjero" | "Nacional" }) => {
      if (!organizationId) throw new Error("Sin organización activa.");
      return insertProveedor({
        nombre: input.nombre.trim(),
        tipo: "Agente de Carga",
        pais: input.pais.trim() || null,
        origen_proveedor: input.origen,
        organization_id: organizationId,
      });
    },
    onSuccess: (prov) => {
      qc.invalidateQueries({ queryKey: queryKeys.costeo.proveedores.porTipo("Agente de Carga") });
      qc.invalidateQueries({ queryKey: queryKeys.proveedores.all });
      notifySuccess(undefined, { title: `Proveedor "${prov.nombre}" creado` });
      onSuccess({ id: prov.id, nombre: prov.nombre, pais: prov.pais ?? null });
    },
    onError: (e: unknown) => {
      notifyError(undefined, {
        title: "No se pudo crear el proveedor",
        description: getErrorMessage(e),
        error: e,
        method: "COSTEO_AGENTE_ALTA_RAPIDA_PROVEEDOR",
      });
    },
  });
}
