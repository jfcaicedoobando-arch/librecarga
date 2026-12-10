import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FILAS_BROKER } from "../services/paginasBroker";

/** Si se redujo la cartera, vuelve a la última página disponible. */
export function usePaginaBroker<T extends { total: number }>(
  clave: (pagina: number) => readonly (string | number)[], consultar: (pagina: number) => Promise<T>,
) {
  const [page, onPageChange] = useState(0);
  const consulta = useQuery({
    queryKey: clave(page),
    queryFn: () => consultar(page),
    refetchInterval: 60_000,
  });
  const total = consulta.data?.total;
  const totalPages = Math.max(1, Math.ceil((total ?? 0) / FILAS_BROKER));
  useEffect(() => {
    if (total !== undefined && page >= totalPages) onPageChange(totalPages - 1);
  }, [page, total, totalPages]);

  return { consulta, pagination: { page, total, totalPages, pageSize: FILAS_BROKER, onPageChange } };
}
