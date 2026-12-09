import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { notifyError } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import {
  crearDemoraVenta, eliminarDemoraVenta, fetchDemorasVenta,
  type DemoraVentaTarifaInput,
} from "@/features/costeo/services/demorasVenta";
import { costeo } from "@/features/costeo/queryKeys";

export function useDemorasVenta() {
  return useQuery({ queryKey: costeo.demorasVenta, queryFn: fetchDemorasVenta });
}

export function useDemorasVentaMutations() {
  const qc = useQueryClient();
  const crear = useMutation({
    mutationFn: (input: DemoraVentaTarifaInput) => crearDemoraVenta(input),
    onSuccess: () => { qc.invalidateQueries({ queryKey: costeo.demorasVenta }); notifySuccess(undefined, { title: "Tarifa creada" }); },
    onError: (e: unknown) => notifyError(undefined, { title: "Error al crear", description: getErrorMessage(e), error: e, method: "FEATURES_COSTEO_HOOKS_USEDEMORASVENTA_1" }),
  });
  const eliminar = useMutation({
    mutationFn: (id: string) => eliminarDemoraVenta(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: costeo.demorasVenta }); notifySuccess(undefined, { title: "Tarifa eliminada" }); },
    onError: (e: unknown) => notifyError(undefined, { title: "Error al eliminar", description: getErrorMessage(e), error: e, method: "FEATURES_COSTEO_HOOKS_USEDEMORASVENTA_2" }),
  });
  return { crear, eliminar };
}
