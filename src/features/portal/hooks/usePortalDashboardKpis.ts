import { addDays, format } from "date-fns";
import { useQuery } from "@tanstack/react-query";
import { fetchPortalResumenEmbarques } from "../services/queries";
import { portal } from "../queryKeys";
import { ESTADOS_EMBARQUE } from "@/features/embarques/constants/embarqueConstants";

const estadoOrden = new Map<string, number>(ESTADOS_EMBARQUE.map((estado, index) => [estado, index]));

export function usePortalDashboardKpis(clienteIds: string[]) {
  const hoy = new Date();
  const fecha = format(hoy, "yyyy-MM-dd");
  return useQuery({
    queryKey: portal.resumenEmbarques(clienteIds, fecha),
    queryFn: async () => {
      const datos = await fetchPortalResumenEmbarques(clienteIds, fecha, format(addDays(hoy, 14), "yyyy-MM-dd"));
      return {
        total: datos.distribucion.reduce((total, fila) => total + fila.total, 0),
        distribucion: [...datos.distribucion]
          .sort((a, b) => (estadoOrden.get(a.estado) ?? 99) - (estadoOrden.get(b.estado) ?? 99))
          .map(({ estado, total }): [string, number] => [estado, total]),
        arribos: datos.arribos,
        recientes: datos.recientes,
      };
    },
    enabled: clienteIds.length > 0,
  });
}
