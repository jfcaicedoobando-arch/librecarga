import { useMutation, useQuery } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import type { TarifaRecargoInput } from "@/features/costeo/services/tarifas";
import { getErrorMessage } from "@/lib/errors";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { almacenajeKeys } from "../queryKeys";
import { crearTarifaAlmacenaje, listarAlmacenes, type TarifaAlmacenajeInput } from "../services/tarifas";

export function useTarifaAlmacenaje(open: boolean, onSaved: () => void) {
  const { organizationId } = useOrgActiva();
  const almacenes = useQuery({
    queryKey: almacenajeKeys.proveedores(organizationId),
    queryFn: () => organizationId ? listarAlmacenes(organizationId) : [],
    enabled: open && !!organizationId,
  });
  const guardar = useMutation({
    mutationFn: ({ tarifa, recargos }: { tarifa: TarifaAlmacenajeInput; recargos: TarifaRecargoInput[] }) => {
      if (!organizationId) throw new Error("Selecciona una empresa antes de guardar.");
      return crearTarifaAlmacenaje(tarifa, recargos, organizationId);
    },
    onSuccess: () => {
      notifySuccess(undefined, { title: "Tarifa de almacenaje guardada" });
      onSaved();
    },
    onError: (error) => notifyError(undefined, {
      title: "No se pudo guardar la tarifa", description: getErrorMessage(error), error, method: "ALMACEN_TARIFA",
    }),
  });
  return { almacenes, guardar };
}
