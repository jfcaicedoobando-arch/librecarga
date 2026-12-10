import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query";
import { fetchMonedaOportunidad } from "@/features/crm/services/monedaOportunidad";

export interface AceptarCotizacionInput {
  oportunidadId: string | null;
  monedaCotizacion: string | null;
  /** Ejecuta el cambio de estado real (mutación de cotización). */
  aplicarEstado: (estado: string) => Promise<void>;
}

export function useAceptarCotizacion({
  oportunidadId,
  monedaCotizacion,
  aplicarEstado,
}: AceptarCotizacionInput) {
  const [open, setOpen] = useState(false);
  const [enviando, setEnviando] = useState(false);

  // JAVASCRIPT-REACT-6A/6B: con `as string` un `oportunidadId` nulo llegaba a
  // la base y ésta respondía 22P02 (`uuid: "null"`).
  // JAVASCRIPT-REACT-6C: `skipToken` dejaba la consulta SIN queryFn, así que un
  // refetch externo (invalidación / cambio de foco) reventaba con
  // "Missing queryFn". Ahora la función siempre existe y se guarda sola.
  const monedaQuery = useQuery({
    queryKey: queryKeys.crm.oportunidadMoneda(oportunidadId),
    queryFn: () => (oportunidadId ? fetchMonedaOportunidad(oportunidadId) : null),
    enabled: open && !!oportunidadId,
    staleTime: 0,
    retry: false,
  });

  const monedaOportunidad = monedaQuery.data ?? null;
  const cargandoMoneda = Boolean(oportunidadId) && (monedaQuery.isPending || monedaQuery.isFetching);
  const monedaNoVerificada = Boolean(oportunidadId) && !cargandoMoneda && (monedaQuery.isError || !monedaOportunidad);
  const hayChoqueMoneda =
    !cargandoMoneda && !monedaNoVerificada && !!oportunidadId
    && !!monedaCotizacion
    && !!monedaOportunidad
    && monedaOportunidad !== monedaCotizacion;

  const abrir = useCallback(() => setOpen(true), []);

  const confirmar = useCallback(async () => {
    if (enviando || cargandoMoneda || monedaNoVerificada || hayChoqueMoneda) return;
    setEnviando(true);
    try {
      await aplicarEstado("Aceptada");
      setOpen(false);
      // El éxito lo notifica la mutación, también cuando hay oportunidad CRM.
    } catch {
      // El toast de error lo emite la mutación / el normalizador de errores.
    } finally {
      setEnviando(false);
      if (oportunidadId) void monedaQuery.refetch();
    }
  }, [
    enviando, cargandoMoneda, monedaNoVerificada, hayChoqueMoneda, oportunidadId,
    aplicarEstado, monedaQuery,
  ]);

  return {
    open,
    setOpen,
    abrir,
    confirmar,
    enviando,
    cargandoMoneda,
    monedaNoVerificada,
    reintentarMoneda: () => void monedaQuery.refetch(),
    hayChoqueMoneda,
    monedaOportunidad,
  };
}
