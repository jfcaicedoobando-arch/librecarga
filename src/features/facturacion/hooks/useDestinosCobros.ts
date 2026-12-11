import { useQuery } from "@tanstack/react-query";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import type { CobroPendiente } from "../domain/intentoCobro";
import { facturacion } from "../queryKeys";
import { destinosCobros } from "../services/destinosCobros";

/** Un solo catálogo de folios por sesión, incluso si la factura ya fue liquidada. */
export function useDestinosCobros(lista: CobroPendiente[], permiteLote: boolean) {
  const scope = captureAuthDataScope();
  const ids = [...new Set(lista.flatMap(({ datos }) => {
    if (datos.tipo === "individual") return [datos.factura_id];
    return permiteLote ? datos.renglones.map(f => f.factura_id) : [];
  }))].sort();
  return useQuery({
    queryKey: facturacion.destinosCobros(scope.organizationId, scope.userId, ids),
    enabled: !!scope.organizationId && !!scope.userId && ids.length > 0,
    queryFn: () => destinosCobros(ids, scope),
    retry: false,
    select: filas => new Map(filas.map(f => [f.id, f])),
  }).data;
}
