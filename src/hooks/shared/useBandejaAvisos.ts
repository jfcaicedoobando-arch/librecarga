import { useState } from "react";
import { useQuery, type QueryKey } from "@tanstack/react-query";

import { avisos } from "@/lib/query/avisos";

interface Opciones<T> {
  key: QueryKey;
  enabled: boolean;
  open: boolean;
  contar: () => Promise<number>;
  leer: (pagina: number) => Promise<T[]>;
  intervalo?: number;
}

// -1 muestra los 50 recientes. Desde 0 se recorre exclusivamente lo pendiente.
export function useBandejaAvisos<T>({ key, enabled, open, contar, leer, intervalo }: Opciones<T>) {
  const [pagina, setPagina] = useState(-1);
  const comun = { staleTime: 30_000, refetchInterval: intervalo };
  const total = useQuery({ ...comun, queryKey: avisos.conteo(key), queryFn: contar, enabled });
  const pendientes = total.data ?? 0;
  const actual = Math.min(pagina, Math.ceil(pendientes / 50) - 1);
  const lista = useQuery({
    ...comun, queryKey: avisos.pagina(key, actual), queryFn: () => leer(actual),
    enabled: enabled && open,
  });
  return {
    data: lista.data,
    noLeidas: pendientes,
    pagina: actual,
    setPagina,
    isLoading: lista.isLoading || total.isLoading,
    isSuccess: lista.isSuccess && total.isSuccess,
    isError: lista.isError || total.isError,
    isFetching: lista.isFetching || total.isFetching,
    refetch: () => Promise.all([lista.refetch(), total.refetch()]),
  };
}
