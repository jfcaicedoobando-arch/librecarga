import { notifyError } from "@/lib/ui/appFeedback";
import { cxp } from "../queryKeys";
import { useMutation, useQuery } from "@tanstack/react-query";
import { expediente } from "../services/expedienteInvoice";

export function useExpedienteInvoice(id: string) {
  const consulta = useQuery({ queryKey: cxp.invoice(id), queryFn: () => expediente(id), retry: false });
  const guardar = useMutation({
    onError: (error) => notifyError(undefined, { title: "No se pudo guardar el expediente de la invoice", error }),
    mutationFn: (values: Record<string, string>) => expediente(id, values),
    onSuccess: async () => {
      await consulta.refetch();
    },
  });
  return { consulta, guardar };
}
