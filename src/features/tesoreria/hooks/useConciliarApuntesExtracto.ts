import { useMutation, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { notifySuccess } from "@/lib/ui/appFeedback";
import type { PedidoApuntes, VistaApuntes } from "../domain/apuntesExtracto";
import { tesoreria } from "../queryKeys";
import { conciliarApuntes, previsualizarApuntes } from "../services/evidencia";

export function useConciliarApuntesExtracto(cuenta: string, seleccion: PedidoApuntes) {
  const sesion = captureAuthDataScope();
  const cache = useQueryClient();
  const consultar = useMutation({ mutationFn: previsualizarApuntes.bind(null, cuenta) });
  const decidir = useMutation({
    mutationFn: (vista: VistaApuntes) => conciliarApuntes(vista, seleccion),
    onSuccess: async () => {
      if (!sesion.isCurrent()) return;
      notifySuccess(undefined, { title: "Apuntes vinculados al extracto." });
      await cache.invalidateQueries({ queryKey: tesoreria.all });
    },
  });
  return { consultar, decidir };
}
