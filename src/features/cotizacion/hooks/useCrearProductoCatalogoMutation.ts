import { useMutation, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import {
  crearProductoCatalogo,
  type CrearProductoCatalogoInput,
  type ProductoCatalogo,
} from "@/features/cotizacion/services/productosCatalogoService";
import { getErrorMessage } from "@/lib/errors";
import { isExpectedTelemetryError } from "@/lib/observability/expectedTelemetryError";
import { notifyError, notifyWarning } from "@/lib/ui/appFeedback";

export function useCrearProductoCatalogoMutation(organizationId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CrearProductoCatalogoInput) =>
      crearProductoCatalogo(organizationId, input),
    onSuccess: (producto) => {
      const key = queryKeys.productosCatalogo(organizationId);
      queryClient.setQueryData<ProductoCatalogo[]>(key, (prev = []) =>
        [...prev.filter((p) => p.id !== producto.id), producto].sort((a, b) =>
          a.nombre.localeCompare(b.nombre, "es"),
        ),
      );
      void queryClient.invalidateQueries({ queryKey: key });
    },
    onError: (e: unknown) => {
      if (isExpectedTelemetryError(e)) {
        notifyWarning(undefined, {
          title: "No se pudo crear el concepto",
          description: getErrorMessage(e),
        });
        return;
      }
      notifyError(undefined, {
        title: "No se pudo crear el concepto",
        error: e,
        method: "CREAR_CONCEPTO_INLINE_FORM",
      });
    },
  });
}
