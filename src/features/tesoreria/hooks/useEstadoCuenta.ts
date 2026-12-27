/**
 * Hook del estado de cuenta bancario (v13.450.0).
 */
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { useOrgFilter } from "@/hooks/shared/useOrgFilter";
import { identificarCobros } from "../domain/cobroVigente";
import { useLibroPagos } from "./useLibroPagos";
import { consultaTesoreria, tesoreria } from "../queryKeys";
import { captureAuthDataScope } from "@/lib/auth/authOperationScope";
import { fetchEstadoCuentaBancario } from "@/features/tesoreria/services/estadoCuenta";

export function useEstadoCuenta(
  cuentaBancariaId: string | null,
  desde: string,
  hasta: string,
) {
  const { organizationId, orgListo } = useOrgFilter();
  const activo = orgListo && !!organizationId && !!cuentaBancariaId && !!desde && !!hasta;
  const consulta = useQuery({
    queryKey: consultaTesoreria(tesoreria.estadoCuenta(cuentaBancariaId, desde, hasta), captureAuthDataScope()),
    queryFn: () => fetchEstadoCuentaBancario(cuentaBancariaId!, desde, hasta),
    enabled: activo,
    staleTime: 30_000,
  });
  const estado = activo && consulta.data?.cuenta_id === cuentaBancariaId ? consulta.data : undefined;
  const buscar = estado?.movimientos.some(m => m.pago_factura_id);
  const libro = useLibroPagos(buscar ? desde : "", buscar ? hasta : "");
  const pagos = buscar && libro.isSuccess && libro.organizationId === organizationId ? libro.data.pagos : null;
  const data = useMemo(() => estado && pagos ? identificarCobros(estado, pagos) : estado, [estado, pagos]);
  return { ...consulta, data, errorCobros: buscar && libro.isError, leyendoCobros: buscar && libro.isLoading };
}
