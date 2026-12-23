import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError } from "@/lib/ui/appFeedback";
import { embarques } from "../queryKeys";
import { margenServicio, terminacionServicio, type ContextoServicio, type RegistrarServicio } from "../services/terminacionServicio";

export function useTerminacionServicio({ org, persona, rol }: ContextoServicio, id: string, adjuntos: string) {
  const client = useQueryClient();
  const queryKey = embarques.terminacion(org, persona, rol, id, adjuntos);
  const consulta = useQuery({
    queryKey, queryFn: () => terminacionServicio(org, id), retry: false, gcTime: 0, staleTime: 0,
  });
  const guardar = useMutation({
    mutationFn: (datos: RegistrarServicio) => terminacionServicio(org, id, datos),
    retry: false,
    onError: error => notifyError(undefined, { title: "No se pudo confirmar el término del servicio", error }),
    onSuccess: resultado => {
      client.setQueryData(queryKey, resultado);
      void client.invalidateQueries({ queryKey: embarques.margenServicioRoot(org) });
    },
  });
  return { consulta, guardar };
}

export function useMargenServicio({ org, persona, rol }: ContextoServicio, mes: string, pagina: number) {
  return useQuery({
    queryKey: embarques.margenServicio(org, persona, rol, mes, pagina),
    queryFn: () => margenServicio(org, mes, pagina),
    enabled: /^\d{4}-(0[1-9]|1[0-2])$/.test(mes),
    retry: false, gcTime: 0, staleTime: 0,
  });
}
