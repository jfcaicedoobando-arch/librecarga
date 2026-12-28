import { useMutation, useQueryClient } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { notifyError } from "@/lib/ui/appFeedback";
import { tesoreria } from "../queryKeys";
import { descargarAviso, guardarAviso } from "../services/expedienteCobro";

export function useDescargaAviso(linea: string) {
  const sesion = captureAuthDataScope();
  return useMutation({
    mutationFn: (id: string) => descargarAviso(linea, id), retry: false,
    onError: (error) => sesion.isCurrent() && notifyError(undefined, { error, title: "No se pudo descargar el aviso de cobro" }),
  });
}

export function useGuardarAviso(restablecerConfirmacion: () => void) {
  const sesion = captureAuthDataScope();
  const cliente = useQueryClient();
  return useMutation({
    mutationFn: guardarAviso, retry: false,
    onError: () => {
      if (sesion.isCurrent()) restablecerConfirmacion();
    },
    onSuccess: async () => {
      if (!sesion.isCurrent()) return;
      restablecerConfirmacion();
      await cliente.invalidateQueries({ queryKey: tesoreria.all });
    },
  });
}
