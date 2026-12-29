/**
 * TC DOF vigente en una fecha concreta (para pagos: el TC del día del pago).
 *
 * En operaciones fiscales se consulta el día exacto. Para estimaciones operativas
 * se admite un registro anterior identificado con `exacto: false`.
 */
import { useQuery } from "@tanstack/react-query";
import { exchangeRates } from "@/features/catalogos/queryKeys";
import {
  fetchTcDofPorFecha,
  type TcDofVigente,
  type UsoTc,
} from "@/features/catalogos/services/tipoCambioDof";

export const tcDofPorFechaKey = exchangeRates.tcDofPorFecha;

export function useTcDofPorFecha(fecha: string | null, enabled = true, uso: UsoTc = "operativo") {
  return useQuery<TcDofVigente | null>({
    queryKey: uso === "fiscal" ? exchangeRates.dofFecha(fecha ?? "") : exchangeRates.tcDofPorFecha(fecha ?? ""),
    queryFn: () => {
      if (!fecha) return null;
      return uso === "fiscal" ? fetchTcDofPorFecha(fecha, uso) : fetchTcDofPorFecha(fecha);
    },
    enabled: enabled && !!fecha,
    staleTime: 15 * 60 * 1000,
    retry: 1,
    // RFE-09 (Ola 11): degradación silenciosa, mismo criterio que UIA-08 en
    // useExchangeRates. Sin TC la UI ya avisa y bloquea (traspasos y lotes);
    // un fallo de este servicio de apoyo no debe disparar el toast global.
    meta: { silentError: true },
  });
}

export type { TcDofVigente };
