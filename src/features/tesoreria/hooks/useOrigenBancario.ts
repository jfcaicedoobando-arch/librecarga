import { useQuery } from "@tanstack/react-query";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { revisaBanco } from "@/lib/conciliacion2027";
import { fetchPagoDetalle } from "../services/pagoDetalle";
import { consultaTesoreria, tesoreria } from "../queryKeys";
// Sólo seguimos una relación explícita pago → auxiliar → línea. No inferirla por importe o referencia.
export function useOrigenBancario({ org, pago, cuenta }: { org: string; pago: string; cuenta: string }) {
  const { role } = usePermissions();
  const sesion = captureAuthDataScope();
  const permitido = !!sesion.userId && sesion.organizationId === org && role === sesion.role && revisaBanco(role);
  const consulta = useQuery({
    queryKey: consultaTesoreria([...tesoreria.pagoDetalle("pago", pago), "origen", cuenta, role], sesion),
    enabled: permitido, retry: false, gcTime: 0,
    queryFn: async () => {
      sesion.assertCurrent();
      const detalle = await fetchPagoDetalle({ tipo: "pago", id: pago });
      sesion.assertCurrent();
      const { pago: origen, movimiento } = detalle;
      if (origen.id !== pago || origen.tipo !== "pago" || origen.es_ajuste || origen.lote_id ||
        origen.cuenta_bancaria_id !== cuenta || movimiento?.cuenta_bancaria_id !== cuenta) return null;
      return { movimiento: movimiento.id, proveedor: origen.contraparte, cuenta: origen.cuenta_alias };
    },
  });
  return permitido && consulta.isSuccess && !consulta.isFetching ? consulta.data : null;
}
