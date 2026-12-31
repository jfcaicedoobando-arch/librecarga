import { useMutation, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";

function mensajeError(e: unknown, fallback: string): string {
  const msg = (e as { message?: string } | null)?.message;
  return msg && msg.trim().length > 0 ? msg : fallback;
}

export function useMutacionDocumento<Entrada, Resultado>(
  accion: "subir" | "eliminar",
  ejecutar: (input: Entrada) => Promise<Resultado>,
  queryKey: QueryKey,
  method: string,
) {
  const qc = useQueryClient();
  const subir = accion === "subir";
  return useMutation({
    mutationFn: (input: Entrada) => ejecutar(input),
    onSuccess: () => {
      notifySuccess(undefined, {
        title: subir ? "Documento agregado al expediente" : "Documento eliminado del expediente",
      });
      void qc.invalidateQueries({ queryKey });
    },
    onError: (error: unknown) => notifyError(undefined, {
      title: subir ? "No se pudo subir el documento" : "No se pudo eliminar el documento",
      description: mensajeError(error, subir
        ? "Intenta de nuevo o revisa el formato del archivo."
        : "Intenta de nuevo en unos segundos."),
      error,
      method,
    }),
  });
}
