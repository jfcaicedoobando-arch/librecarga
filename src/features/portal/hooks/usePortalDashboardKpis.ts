import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { todayLocalISOPlus } from "@/lib/date/today";
import { parseLocalMx } from "@/lib/date/mx";
import { useQuery } from "@tanstack/react-query";
import { fetchPortalResumenEmbarques, contarCotizacionesPendientes } from "../services/queries";
import { portal } from "../queryKeys";
import { ESTADOS_EMBARQUE } from "@/lib/domain/embarqueEstados";

const estadoOrden = new Map<string, number>(ESTADOS_EMBARQUE.map((estado, index) => [estado, index]));

export function usePortalDashboardKpis(clienteIds: string[]) {
  const fecha = useDiaNegocio();
  return useQuery({
    queryKey: portal.resumenEmbarques(clienteIds, fecha),
    queryFn: async () => {
      const datos = await fetchPortalResumenEmbarques(clienteIds, fecha, todayLocalISOPlus(14, parseLocalMx(fecha)));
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

export function usePortalCotizacionesPendientes(clienteIds: string[]) {
  const hoy = useDiaNegocio();
  return useQuery({
    queryKey: portal.cotizacionesPendientes(clienteIds, hoy),
    queryFn: () => contarCotizacionesPendientes(clienteIds, hoy),
    enabled: clienteIds.length > 0,
  });
}
