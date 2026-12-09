import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { calcularFlujoProyectado } from "@/features/tesoreria/domain";
import { fetchLiquidacionesPendientes } from "@/features/tesoreria/services";
import { useCobranza } from "@/features/facturacion/hooks";
import { useFacturasCxP } from "@/features/cxp/hooks";
import { useOrgFilter } from "@/hooks/shared";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { useSaldosCuentas } from "./useTesoreriaCuentas";
import { useExchangeRates } from "@/features/catalogos/hooks/useExchangeRates";

export interface EstadoTasasFlujo {
  cargado: boolean;
  error: boolean;
  usdMxn?: number | null;
  eurMxn?: number | null;
  fecha?: string | null;
}

/**
 * MNY-NEW-05 — clave de caché de las tasas usadas por el flujo proyectado.
 *
 * Antes la query se keyeaba sólo por (días, organización): si el TC del DOF
 * todavía no había llegado, el flujo se calculaba y se cacheaba 60 s SIN las
 * monedas extranjeras aunque el TC llegara un instante después. La clave ahora
 * distingue USD/EUR/fecha y `null` cuando aún no hay respuesta estable, así
 * que la llegada del TC produce un cálculo nuevo (nunca paridad 1:1).
 */
export function claveTasasFlujo(estado: EstadoTasasFlujo): string | null {
  if (!estado.cargado) return null;
  if (estado.error) return "tc-error";
  const usd = estado.usdMxn ?? "sin";
  const eur = estado.eurMxn ?? "sin";
  const fecha = estado.fecha ?? "sin";
  return `usd:${usd}|eur:${eur}|f:${fecha}`;
}

function resolverTasas(tcQ: ReturnType<typeof useExchangeRates>) {
  const esReal = tcQ.data && !tcQ.data.esFallback;
  const usdReal = esReal ? tcQ.data.usdMxn : undefined;
  const eurReal = esReal && !tcQ.data.eurEsFallback ? tcQ.data.eurMxn : undefined;
  const fechaAplicada = tcQ.data?.fechaAplicada ?? null;
  const claveTc = claveTasasFlujo({
    cargado: tcQ.isSuccess || tcQ.isError,
    error: tcQ.isError,
    usdMxn: usdReal,
    eurMxn: eurReal,
    fecha: fechaAplicada,
  });
  return { usdReal, eurReal, fechaAplicada, claveTc };
}

export function useFlujoProyectado(dias = 90) {
  const { organizationId, orgListo } = useOrgFilter();
  const cobranzaQ = useCobranza({});
  const cxpQ = useFacturasCxP({});
  const cuentasQ = useSaldosCuentas();
  const tcQ = useExchangeRates();
  const diaNegocio = useDiaNegocio();
  const { usdReal, eurReal, fechaAplicada, claveTc } = resolverTasas(tcQ);

  const liquidacionesQ = useQuery({
    queryKey: queryKeys.tesoreria.flujoProyectadoPorOrg(
      dias,
      organizationId ?? null,
      claveTc,
    ),
    queryFn: () => fetchLiquidacionesPendientes(organizationId ?? null),
    enabled:
      orgListo !== false &&
      !!organizationId &&
      claveTc !== null &&
      !cobranzaQ.isLoading &&
      !cxpQ.isLoading &&
      !cuentasQ.isLoading,
    staleTime: 60_000,
  });

  const data = useMemo(() => {
    const cuentas = cuentasQ.data;
    const cobranza = cobranzaQ.data;
    const cxp = cxpQ.data;
    const liquidaciones = liquidacionesQ.data;
    if (
      claveTc === null ||
      !Array.isArray(cuentas) ||
      !Array.isArray(cobranza) ||
      !Array.isArray(cxp) ||
      !Array.isArray(liquidaciones)
    ) {
      return undefined;
    }
    return calcularFlujoProyectado({
      cuentas,
      cobranza,
      cxp,
      liquidaciones,
      dias,
      hoy: new Date(`${diaNegocio}T00:00:00`),
      tipoCambioUsd: usdReal,
      tipoCambioEur: eurReal,
      tipoCambioFecha: fechaAplicada,
    });
  }, [
    claveTc,
    cobranzaQ.data,
    cxpQ.data,
    cuentasQ.data,
    liquidacionesQ.data,
    dias,
    diaNegocio,
    usdReal,
    eurReal,
    fechaAplicada,
  ]);

  const isLoading = [cobranzaQ, cxpQ, cuentasQ, liquidacionesQ].some((q) => q.isLoading) || claveTc === null;
  const error = cobranzaQ.error ?? cxpQ.error ?? cuentasQ.error ?? liquidacionesQ.error;
  const isError = Boolean(error);
  const isSuccess = data !== undefined && !isError;
  const fetchStatus = liquidacionesQ.fetchStatus;
  const refetch = () => {
    [cobranzaQ, cxpQ, cuentasQ, liquidacionesQ].forEach((q) => void q.refetch());
  };

  return { data, isLoading, isError, isSuccess, fetchStatus, error, refetch };
}
