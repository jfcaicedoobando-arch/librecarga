/**
 * Subcomponentes de `BandejaPricingPanel`: fila con estado derivado
 * Cotizada/Finalizada y detalle enfocable por teclado.
 */
import { useEffect, useRef } from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useSolicitudPricing } from "@/features/crm/hooks/usePricingCrm";
import { ETIQUETA_ESTADO_PRICING, type SolicitudPricingRow } from "@/features/crm/services/pricing/tiposPricing";
import { RelojPricing } from "@/features/crm/components/pricing/RelojPricing";
import { estaVencida } from "@/features/crm/services/pricing/estadosPricing";
import { SolicitudPricingDetalle } from "@/features/crm/components/pricing/SolicitudPricingDetalle";

const VARIANTE_ESTADO: Record<string, BadgeProps["variant"]> = {
  cotizada: "success",
  respondida: "info",
  info_requerida: "warning",
  cancelada: "destructive",
  sin_opcion: "neutral",
};

export function DetalleDeSolicitud({ id, onClose }: { id: string; onClose: () => void }) {
  const detalle = useSolicitudPricing(id);
  const titulo = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    titulo.current?.focus();
  }, [id]);

  return (
    <section id="detalle-solicitud-pricing" aria-labelledby="titulo-solicitud-pricing" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 ref={titulo} id="titulo-solicitud-pricing" tabIndex={-1} className="text-subsection">
          Detalle de la solicitud
        </h2>
        <Button size="sm" variant="outline" onClick={onClose}>Cerrar detalle</Button>
      </div>
      {detalle.isLoading ? (
        <div role="status"><EmptyStateInline loading message="Cargando el detalle de la solicitud…" /></div>
      ) : detalle.isError ? (
        <ErrorStateInline
          message="No se pudo cargar el detalle de la solicitud."
          onRetry={() => void detalle.refetch()}
          retrying={detalle.isFetching}
        />
      ) : detalle.data ? (
        <SolicitudPricingDetalle key={detalle.data.id} solicitud={detalle.data} />
      ) : (
        <EmptyStateInline message="La solicitud no está disponible o ya no tienes acceso." />
      )}
    </section>
  );
}

export function FilaSolicitudPricing({ solicitud, activa, onClick }: {
  solicitud: SolicitudPricingRow;
  activa: boolean;
  onClick: () => void;
}) {
  const {
    folio, estado, cliente, servicio, origen, pol, destino, pod,
    enviada_at, vence_at, respondida_at, cotizacion_finalizada,
  } = solicitud;
  const ruta = [servicio, origen ?? pol, destino ?? pod].filter(Boolean).join(" · ");

  return (
    <button
      type="button"
      onClick={onClick}
      aria-expanded={activa}
      aria-controls={activa ? "detalle-solicitud-pricing" : undefined}
      className="flex w-full flex-col gap-2 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-muted/50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-expanded:border-primary aria-expanded:bg-muted/25 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="font-mono font-semibold text-body">{folio}</span>
        <Badge variant={VARIANTE_ESTADO[estado] ?? "outline"}>
          {ETIQUETA_ESTADO_PRICING[estado] ?? estado}
        </Badge>
        {estado === "cotizada" && cotizacion_finalizada && (
          <Badge variant="outline" size="sm" className="font-mono">
            Finalizada · {cotizacion_finalizada.folio}
          </Badge>
        )}
        {estaVencida(solicitud, new Date()) && <Badge variant="destructive">Vencida</Badge>}
        {solicitud.perdida_at && <Badge variant="destructive">Perdida</Badge>}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 flex-1">
        <span className="text-body-sm font-medium text-foreground truncate">{cliente ?? "Sin cliente"}</span>
        {ruta && <span className="text-body-sm text-muted-foreground truncate">{ruta}</span>}
      </div>

      <span className="sm:ml-auto shrink-0">
        <RelojPricing
          enviadaAt={enviada_at}
          venceAt={vence_at}
          respondidaAt={respondida_at}
          cancelada={estado === "cancelada" || estado === "sin_opcion"}
          pausada={estado === "info_requerida"}
        />
      </span>
    </button>
  );
}
