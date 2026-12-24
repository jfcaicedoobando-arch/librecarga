import { notifyError } from "@/lib/ui/appFeedback";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tesoreria } from "../queryKeys";
import { decidirPropuesta, leerBandeja, leerConexiones, leerPropuesta, type DecisionMcp, type SesionMcp, type SesionAccesoMcp } from "../services/mcp";

export function useConexionesMcp(sesion: SesionAccesoMcp) {
  return useQuery({
    queryKey: tesoreria.conexionesMcp(sesion.org, sesion.persona),
    queryFn: () => leerConexiones(sesion), retry: false, gcTime: 0, refetchInterval: 30_000,
  });
}

export function useBandejaMcp(s: SesionMcp, enabled = true) {
  return useQuery({
    queryKey: tesoreria.mcp(s.org, s.persona, s.cuenta, "bandeja"),
    queryFn: () => leerBandeja(s), enabled, retry: false, gcTime: 0,
  });
}

export function useDetalleMcp(s: SesionMcp, id: string) {
  const client = useQueryClient();
  const queryKey = tesoreria.mcp(s.org, s.persona, s.cuenta, id);
  const consulta = useQuery({
    queryKey, queryFn: () => leerPropuesta(s, id), retry: false, gcTime: 0,
  });
  const decidir = useMutation({
    onError: error => notifyError(undefined, { title: "Comprueba el acuse de la propuesta", error }),
    mutationFn: (decision: DecisionMcp) => decidirPropuesta(s, decision),
    retry: false,
    onSuccess: data => {
      client.setQueryData(queryKey, data);
      void client.invalidateQueries({ queryKey: tesoreria.all });
    },
  });
  return { consulta, decidir };
}
