import { cxp } from "../queryKeys";
import { useMutation, useQuery } from "@tanstack/react-query";
import { expediente } from "../services/expedienteInvoice";

export function useExpedienteInvoice(id: string) {
  const consulta = useQuery({ queryKey: cxp.invoice(id), queryFn: () => expediente(id), retry: false });
  const guardar = useMutation({
    mutationFn: (values: Record<string, string>) => expediente(id, values),
    onSuccess: async () => {
      await consulta.refetch();
    },
  });
  return { consulta, guardar };
}
