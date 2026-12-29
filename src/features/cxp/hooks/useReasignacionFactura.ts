import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { revisarReasignacion } from "../services/reasignarFactura";
import type { FacturaCxP } from "../types";
import { useConceptosCostoAbiertos } from "./useConceptosCostoAbiertos";
import { invalidatePagoProveedorQueries } from "./usePagosProveedor";

interface Opciones {
  factura: FacturaCxP;
  solicitud: string | null;
  org: string;
  clave: string;
  costo: string;
  activo: boolean;
}

export function useReasignacionFactura({ factura: f, solicitud, org, clave, costo, activo }: Opciones) {
  const manual = solicitud === null;
  const costos = useConceptosCostoAbiertos(manual && activo ? f.proveedor_id : null, org);
  const opciones = costos.data?.filter(c => c.embarque_id !== f.embarque_id && c.moneda === f.moneda &&
    Math.round(c.monto * 100) === Math.round(f.subtotal * 100));
  const destino = opciones?.find(c => c.id === costo)?.embarque_id;
  const visible = !manual || (!!destino && !costos.isError);
  const consulta = useQuery({
    queryKey: queryKeys.cxp.reasignacion(f.id, clave, costo, destino),
    queryFn: () => revisarReasignacion(manual ? { factura: f.id, destino: destino ?? "", costo } : { factura: f.id, solicitud }),
    enabled: activo && visible,
    retry: false, staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false,
  });
  return { costos, opciones, visible, consulta, manual };
}

export function useRefrescarReasignacion() {
  const qc = useQueryClient();
  return (factura: string) => {
    invalidatePagoProveedorQueries(qc, factura, true);
    for (const queryKey of [queryKeys.proveedorFacturas.all, queryKeys.conceptosCosto.all, queryKeys.embarques.all, queryKeys.embarques.conceptosCosto()]) {
      void qc.invalidateQueries({ queryKey });
    }
  };
}
