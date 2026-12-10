import { useTarifasAereasSugeridas } from "@/features/crm/hooks/useTarifasAereasSugeridas";
import { useTarifasTerrestresSugeridas } from "@/features/crm/hooks/useTarifasTerrestresSugeridas";
import { iataDeEtiqueta } from "@/features/crm/services/pricing/tarifasAereasSugeridas";
import { criterioTerrestre } from "@/features/crm/services/pricing/tarifasTerrestresSugeridas";
/** Envío final a Pricing, tras revisar que el tarifario no tiene opción útil. */
import { Send } from "lucide-react";
import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Card, CardContent } from "@/components/ui/card";
import { useAccionSolicitud } from "@/features/crm/hooks/usePricingCrm";
import { camposFaltantesSolicitud } from "@/features/crm/services/pricing/camposObligatorios";
import { actualizarSolicitud } from "@/features/crm/services/pricing/pricingCrm";
import { useOpcionesTarifario } from "@/features/crm/hooks/useOpcionesTarifario";
import { mensajeErrorPricing } from "@/features/crm/services/pricing/tiposPricing";
import { notifyError } from "@/lib/ui/appFeedback";
import type { SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { useAdjuntosSolicitudPricing } from "@/features/crm/hooks/useAdjuntosSolicitudPricing";
import { faltaMsdsPricing } from "@/features/crm/services/pricing/msdsPricing";

export function EnviarSolicitudFinal({ solicitud: s, puede }: { solicitud: SolicitudPricingRow; puede: boolean }) {
  const generation = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  if (s.estado !== "borrador" || !puede) return null;
  const Envio = s.servicio === "Aéreo" ? EnvioAereo : s.servicio === "Terrestre" ? EnvioTerrestre : EnvioMaritimo;
  return <Envio key={JSON.stringify([s.id, s.organization_id, s.oportunidad_id, generation])} solicitud={s} />;
}

function useValidacionMsds(s: SolicitudPricingRow) {
  const archivos = useAdjuntosSolicitudPricing(s.organization_id, s.id, s.imo === true);
  const faltaMsds = faltaMsdsPricing(s.imo, archivos.adjuntos.map((a) => a.nombre));
  const consultandoMsds = s.imo === true && (archivos.isLoading || archivos.isFetching);
  const errorMsds = s.imo === true && !!archivos.error;
  return { archivos, faltaMsds, bloqueada: consultandoMsds || errorMsds, errorMsds };
}

type SolicitudEnvio = { solicitud: SolicitudPricingRow };
type RevisionTarifario = { opciones: readonly unknown[]; isLoading: boolean; isError: boolean; isFetching: boolean; reintentar: () => unknown };

function EnvioMaritimo({ solicitud }: SolicitudEnvio) {
  return <SesionEnvio solicitud={solicitud} revision={useOpcionesTarifario(solicitud)} />;
}

function EnvioAereo({ solicitud: s }: SolicitudEnvio) {
  const q = useTarifasAereasSugeridas(s.organization_id, iataDeEtiqueta(s.pol), iataDeEtiqueta(s.pod), s.fecha_tentativa_carga);
  return <SesionEnvio solicitud={s} revision={{ ...q, opciones: q.data ?? [], reintentar: q.refetch }} />;
}

function EnvioTerrestre({ solicitud: s }: SolicitudEnvio) {
  const q = useTarifasTerrestresSugeridas(s.organization_id, criterioTerrestre(s), s.fecha_tentativa_carga);
  return <SesionEnvio solicitud={s} revision={{ ...q, opciones: q.data ?? [], reintentar: q.refetch }} />;
}

function SesionEnvio({ solicitud: s, revision }: SolicitudEnvio & { revision: RevisionTarifario }) {
  const accion = useAccionSolicitud();
  const { opciones, isLoading, isError, isFetching, reintentar } = revision;
  const { archivos, faltaMsds, bloqueada, errorMsds } = useValidacionMsds(s);
  const faltan = camposFaltantesSolicitud(s).concat(faltaMsds && !bloqueada ? ["Hoja de seguridad (MSDS) en PDF"] : []);
  const envioBloqueado = isLoading || isError || isFetching || bloqueada || faltan.length > 0;
  const montada = useRef(false);
  const enCurso = useRef(false);
  useLayoutEffect(() => {
    montada.current = true;
    return () => { montada.current = false; };
  }, []);
  const enviar = async () => {
    if (enCurso.current || !montada.current || envioBloqueado) return;
    enCurso.current = true;
    // Con coincidencias vigentes se piden más opciones; sin ellas es una ruta nueva.
    try {
      await actualizarSolicitud(s.id, { tipo_solicitud: opciones.length > 0 ? "nuevas_tarifas" : "nueva_ruta" });
    } catch (e) {
      enCurso.current = false;
      notifyError(undefined, { title: "No se pudo enviar a Pricing", description: mensajeErrorPricing(e), error: e, method: "CRM_PRICING_TIPO" });
      return;
    }
    if (!montada.current) { enCurso.current = false; return; }
    accion.mutate({ id: s.id, oportunidadId: s.oportunidad_id, accion: "enviar", vigente: () => montada.current }, {
      onSettled: () => { enCurso.current = false; },
    });
  };
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center gap-3 py-4">
        {errorMsds && <ErrorStateInline title="No se pudo verificar la MSDS" message="Reintenta antes de enviar a Pricing."
          onRetry={() => void archivos.refetch()} retrying={archivos.isFetching} />}
        {isError ? (
          <ErrorStateInline
            title="No se pudo consultar el tarifario"
            message="Reintenta la consulta antes de enviar a Pricing."
            onRetry={() => void reintentar()}
            retrying={isFetching}
            className="w-full"
          />
        ) : <p className="text-body-sm text-muted-foreground">
          {faltan.length > 0 ? `Para enviar, completa: ${faltan.join(", ")}.`
            : isLoading || isFetching ? "Consultando el tarifario…"
              : opciones.length > 0 ? "Las opciones del tarifario no bastan; pediré más a Pricing."
              : "No hay tarifas que coincidan; Pricing buscará una ruta nueva."}
        </p>}
        <Button size="sm" className="ml-auto" disabled={accion.isPending || envioBloqueado}
          onClick={() => { void enviar(); }}>
          <Send className="mr-1 size-4" /> Enviar a Pricing
        </Button>
      </CardContent>
    </Card>
  );
}
