/**
 * Tipo de cambio inicial para capturas nuevas (embarques, proformas).
 *
 * Fuente de verdad: historial DOF (`tipos_cambio_dof`, alimentado por el cron
 * diario). Si falta el registro del día, devuelve el último registro anterior
 * indicando su fecha. Si el historial no está disponible, cae al servicio
 * remoto de tipos de cambio como sugerencia.
 *
 * v13.410.0
 */
import { todayLocalISO } from "@/lib/date/today";
import { useQuery } from "@tanstack/react-query";
import { fetchHistorialTcDof } from "@/features/catalogos/services/tipoCambioDof";
import { exchangeRates } from "@/features/catalogos/queryKeys";
import { useExchangeRates } from "@/features/catalogos/hooks/useExchangeRates";

export interface TcInicial {
  usdMxn: number;
  eurMxn: number | null;
  /** Fecha de aplicación (ISO `YYYY-MM-DD`) cuando la fuente es DOF. */
  fecha: string | null;
  fuente: "DOF" | "remoto";
  /** EF-04: el TC USD proviene de un fallback estimado, no de una fuente real. */
  esFallback: boolean;
  /** EF-04: el TC EUR proviene del fallback estimado (18.5 hardcodeado). */
  eurEsFallback: boolean;
}

export function useTcInicial(): { data: TcInicial | null; isLoading: boolean } {
  const hoy = todayLocalISO();
  const dof = useQuery({
    queryKey: exchangeRates.inicial(hoy),
    queryFn: () => fetchHistorialTcDof(1, hoy),
    staleTime: 15 * 60 * 1000,
    retry: 1,
  });
  const fila = dof.data?.[0];
  const tieneUsdDof = Boolean(fila && Number(fila.usd_mxn) > 0);
  const necesitaRemoto = !dof.isLoading && (!tieneUsdDof || fila?.eur_mxn == null);
  const remoto = useExchangeRates(undefined, { enabled: necesitaRemoto });

  if (fila && Number(fila.usd_mxn) > 0) {
    return {
      data: {
        usdMxn: Number(fila.usd_mxn),
        eurMxn: fila.eur_mxn == null ? null : Number(fila.eur_mxn),
        fecha: fila.fecha,
        fuente: "DOF",
        esFallback: false,
        eurEsFallback: fila.eur_mxn == null,
      },
      isLoading: false,
    };
  }

  if (!dof.isLoading && remoto.data) {
    const esFb = remoto.data.esFallback === true;
    const eurEsFb = remoto.data.eurEsFallback === true || esFb;
    return {
      data: {
        usdMxn: remoto.data.usdMxn,
        eurMxn: eurEsFb ? null : remoto.data.eurMxn,
        fecha: null,
        fuente: "remoto",
        esFallback: esFb,
        eurEsFallback: eurEsFb,
      },
      isLoading: false,
    };
  }

  return { data: null, isLoading: dof.isLoading || remoto.isLoading };
}
