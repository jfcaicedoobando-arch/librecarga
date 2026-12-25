import { notifyError } from "@/lib/ui/appFeedback";
import { cxp } from "../queryKeys";
import { useMutation, useQuery } from "@tanstack/react-query";
import { expediente, cobertura } from "../services/expedienteInvoice";

export function useCoberturaInvoice(id: string, org: string) {
  return useQuery({
    queryKey: cxp.cobertura(id, org),
    queryFn: () => cobertura(id),
    retry: false,
  });
}

export function useExpedienteInvoice(id: string, org?: string) {
  const consulta = useQuery({ queryKey: cxp.invoice(id, org), queryFn: () => expediente(id), retry: false });
  const guardar = useMutation({
    onError: (error) => notifyError(undefined, { title: "No se pudo guardar el expediente de la invoice", error }),
    mutationFn: (values: Record<string, string>) => expediente(id, { ...values, version: String(consulta.data?.id ?? 0) }),
    onSuccess: async () => {
      await consulta.refetch();
    },
  });
  return { consulta, guardar };
}
