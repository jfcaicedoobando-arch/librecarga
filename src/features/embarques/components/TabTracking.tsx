import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type Ref } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Plus, Clock, AlertTriangle } from "lucide-react";
import { useEventosEmbarque } from "@/features/embarques/hooks";
import { usePermissions } from "@/hooks/shared";

import { FasesEmbarqueStepper } from "./tracking/FasesEmbarqueStepper";
import { TrackingEventTimeline } from "./tracking/TrackingEventTimeline";
import { TrackingNuevoEventoForm } from "./tracking/TrackingNuevoEventoForm";
import { TrackingNavieraActions } from "./tracking/TrackingNavieraActions";
import { FechaEntregaCard } from "./tracking/FechaEntregaCard";
import { formatDate } from "@/lib/formatters";
import { esEmbarqueArribado, esEtaVencida } from "@/features/embarques/domain/embarqueFases";
import type { EmbarqueTracking } from "@/features/embarques/types/tracking";
import { computeFreshness, type Freshness } from "@/features/embarques/domain/trackingFreshness";


type EmbarqueTrackingProps = EmbarqueTracking;

interface Props {
  embarqueId: string;
  embarque?: EmbarqueTrackingProps | null;
  onDirtyChange?: (dirty: boolean) => void;
  confirmarDescarte?: (accion: () => void) => void;
}


function EtaVencidaBanner({ eta }: { eta: string }) {
  return (
    <Alert variant="destructive">
      <AlertTriangle className="h-4 w-4" aria-hidden />
      <AlertTitle>ETA vencida</AlertTitle>
      <AlertDescription>
        La ETA era {formatDate(eta, "dd/MM/yyyy")}. Consulta al transportista y
        actualiza el estado o la fecha de llegada real.
      </AlertDescription>
    </Alert>
  );
}

function FreshnessHeader({
  freshness, canEdit, onToggleForm, disclosure,
}: {
  freshness: Freshness;
  canEdit: boolean;
  onToggleForm: () => void;
  disclosure: { id: string; open: boolean; trigger: Ref<HTMLButtonElement> };
}) {
  const badgeLabel = freshness.etaProxima ? "Actualiza antes del arribo" : "Requiere actualización";
  return (
    <div className="flex items-center justify-between flex-wrap gap-2">
      <div className="flex items-center gap-2 text-body">
        <Clock className="h-4 w-4 text-muted-foreground" />
        <span className="text-muted-foreground">{freshness.label}</span>
        {freshness.critical && <Badge variant="warning">{badgeLabel}</Badge>}
      </div>
      {canEdit && (
        <Button size="sm" onClick={onToggleForm} ref={disclosure.trigger}
          title="Registra Actualizar ETA o Registrar llegada real"
          aria-expanded={disclosure.open} aria-controls={disclosure.id}>
          <Plus className="h-4 w-4 mr-1" aria-hidden /> {disclosure.open ? "Ocultar opciones de registro" : "Registrar Evento"}
        </Button>
      )}
    </div>
  );
}

// eslint-disable-next-line complexity -- Render de alto nivel con múltiples secciones condicionales opcionales; extraer más subcomponentes fragmentaría el layout.
export function TabTracking({ embarqueId, embarque, onDirtyChange, confirmarDescarte }: Props) {
  const { data: eventos = [], isLoading, isError, isFetching, refetch } = useEventosEmbarque(embarqueId);
  const { canEdit, role } = usePermissions();
  const [formAbierto, setFormAbierto] = useState(false);
  const formId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const enfocarPanel = useCallback((panel: HTMLDivElement | null) => panel?.focus({ preventScroll: true }), []);
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

  const cerrarFormulario = () => {
    onDirtyChange?.(false);
    setFormAbierto(false);
    trigger.current?.focus({ preventScroll: true });
  };
  const alternarFormulario = () => {
    if (!formAbierto) setFormAbierto(true);
    else if (confirmarDescarte) confirmarDescarte(cerrarFormulario);
    else cerrarFormulario();
  };

  const arribado = esEmbarqueArribado(embarque);
  const freshness = useMemo(
    () => computeFreshness(eventos, embarque?.eta, arribado, embarque?.estado),
    [eventos, embarque?.eta, arribado, embarque?.estado],
  );
  const etaVencida = esEtaVencida(embarque);
  const showEtaBanner = etaVencida && embarque?.eta;

  return (
    <div className="space-y-6">
      {embarque && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle>Avance del embarque</CardTitle>
          </CardHeader>
          <CardContent>
            <FasesEmbarqueStepper
              embarque={{
                modo: embarque.modo,
                tipo: embarque.tipo,
                estado: embarque.estado,
                etd: embarque.etd,
                eta: embarque.eta,
                fecha_creacion: embarque.fecha_creacion,
                fecha_llegada_real: embarque.fecha_llegada_real,
                cotizacion_id: embarque.cotizacion_id,
                updated_at: embarque.updated_at,
              }}
            />
          </CardContent>
        </Card>
      )}


      {embarque && (
        <TrackingNavieraActions
          modo={embarque.modo}
          naviera={embarque.naviera}
          aerolinea={embarque.aerolinea}
          blMaster={embarque.bl_master}
          mawb={embarque.mawb}
        />
      )}

      {showEtaBanner && <EtaVencidaBanner eta={embarque.eta!} />}
      {embarque && ["Entregado", "EIR", "Por liquidar", "Cerrado"].includes(embarque.estado) &&
        ["coordinador_logistico", "gerente_operaciones", "admin", "admin_org", "contador", "gerente_visor", "super_admin"].some((r) => r === role) &&
        <FechaEntregaCard key={embarqueId} embarqueId={embarqueId} llegada={embarque.fecha_llegada_real} />}

      <FreshnessHeader
        freshness={isLoading
          ? { ...freshness, label: "Consultando la última actualización…", critical: false }
          : isError ? { ...freshness, label: "Actividad de tracking sin verificar", critical: false } : freshness}
        canEdit={canEdit}
        onToggleForm={alternarFormulario}
        disclosure={{ id: formId, open: formAbierto, trigger }}
      />

      <div id={formId} hidden={!formAbierto}>
        {formAbierto && <div ref={enfocarPanel} role="region" aria-label="Opciones de registro de tracking" tabIndex={-1}>
          <TrackingNuevoEventoForm
          embarqueId={embarqueId}
          modoTransporte={embarque?.modo}
          estadoActual={embarque?.estado}
          etaActual={embarque?.eta}
          etd={embarque?.etd}
          fechaLlegadaRealActual={embarque?.fecha_llegada_real}
          destinoDefault={
            embarque?.puerto_destino ?? embarque?.aeropuerto_destino ?? embarque?.ciudad_destino ?? ""
          }
          onClose={cerrarFormulario}
          onDirtyChange={onDirtyChange}
          confirmarDescarte={confirmarDescarte}
          />
        </div>}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle>Línea de tiempo</CardTitle>
        </CardHeader>
        <CardContent>
          {isError ? (
            <ErrorStateInline
              title="No se pudo consultar la línea de tiempo"
              message="Reintenta para ver los eventos de este embarque."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : <TrackingEventTimeline eventos={eventos} isLoading={isLoading} modo={embarque?.modo} />}
        </CardContent>
      </Card>
    </div>
  );
}
