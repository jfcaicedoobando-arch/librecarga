import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { tesoreria } from "../queryKeys";
import { revisarLote, aplicarLote } from "../services/revisionLote";

export function useRevisionLote(scope: string, lote: string) {
  const client = useQueryClient();
  const q = useQuery({
    queryKey: tesoreria.revisionLote(scope),
    queryFn: () => revisarLote(lote), retry: false, gcTime: 0,
  });
  // Si se pierde el acuse, volver a leer sin repetir el ajuste. El panel muestra el aviso.
  const actualizar = () => { void client.invalidateQueries({ queryKey: tesoreria.all }); };
  const confirmar = useMutation({
    mutationFn: aplicarLote, retry: false,
    onError: actualizar,
    onSuccess: actualizar,
  });
  return { q, confirmar };
}
