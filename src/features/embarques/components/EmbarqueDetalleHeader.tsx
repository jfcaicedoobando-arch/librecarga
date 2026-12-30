import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { DetailHeader } from "@/components/shared/DetailHeader";
import { useVolver } from "@/hooks/shared/useVolver";

import { toTitleCase } from "@/lib/formatters";
import { EmbarqueStatusChip } from "./EmbarqueStatusChip";
import { EmbarqueBadgeAdmin } from "./EmbarqueBadgeAdmin";
import { EmbarqueHeaderDialogs } from "./EmbarqueHeaderDialogs";
import { EmbarqueDetalleHeaderActions } from "./EmbarqueDetalleHeaderActions";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { useCotizacionFolio } from "@/features/cotizacion/hooks";
import { useEmbarqueEstadoActions } from "@/features/embarques/hooks/useEmbarqueEstadoActions";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { EstadoDivergenteHint } from "./header/EstadoDivergenteHint";
import { SalidaPendienteAlert } from "./header/SalidaPendienteAlert";
import { CartaEncomiendaButton } from "./header/CartaEncomiendaButton";
import { Hint } from "@/components/shared/Hint";
import { useState } from "react";
import { ConfirmarFechaEntrega } from "./tracking/ConfirmarFechaEntrega";
import { AvisoVerificacionDocumental } from "./tabDocumentos/AvisoVerificacionDocumental";

/**
 * v13.309.50 · PR-S2-B: el header ahora consume internamente
 * `useEmbarqueEstadoActions` (patrón `useEmbarqueDetalleTabsData`), lo que
 * reduce la superficie del componente de 33 → 10 props. La ruta sólo pasa
 * el embarque, el estado visual, los callbacks de navegación por tab y los
 * disparadores de diálogos globales (eliminar/duplicar/compartir tracking).
 */
interface Props {
  embarque: EmbarqueRow;
  embarqueId: string;
  estadoVisual: string;
  siguienteEstado: string | null;
  canEdit: boolean;
  trackingPending: boolean;
  tieneLinkActivo: boolean;
  onCompartirTracking: () => void;
  onRevocarTracking: () => void;
  onAbrirEliminar: () => void;
  onAbrirDuplicar: () => void;
  onNavigateTab: (tab: "documentos" | "tracking" | "cierre") => void;
  confirmarSalida?: (accion: () => void) => void;
}
export function EmbarqueDetalleHeader({
  embarque, embarqueId, estadoVisual, siguienteEstado, canEdit,
  trackingPending, tieneLinkActivo, onCompartirTracking, onRevocarTracking,
  onAbrirEliminar, onAbrirDuplicar,
  onNavigateTab, confirmarSalida,
}: Props) {
  const volver = useVolver("/embarques");
  const [capturaEntrega, setCapturaEntrega] = useState(false);
  const { isAdmin, role } = usePermissions();
  const puedeReabrir = isAdmin && estadoVisual === "Cerrado";
  const puedeConsultarCotizacion = hasRouteAccess(role, "/cotizaciones");
  const cotizacionOrigen = useCotizacionFolio(puedeConsultarCotizacion ? embarque.cotizacion_id : null);

  const {
    handleAvanzarEstado,
    handleReabrir, reabrirEmbarque,
    handleCancelar, tieneDeudaPendiente,
    warnCierreOpen, setWarnCierreOpen, confirmarCierreSinProforma, conceptosSinProforma,
    docsFaltantes, docsBloqueantes, faltantesConfirmado, sinVerificar,
    warnDocsOpen, setWarnDocsOpen, blockDocsOpen, setBlockDocsOpen,
    blockFechaLlegadaOpen, setBlockFechaLlegadaOpen,
    confirmarAvanceConDocsPendientes,
    avanzarEstado,
    cierreEsSiguiente, rolPuedeCerrar, cierrePuedeAvanzar, cierreMotivoBloqueo,
  } = useEmbarqueEstadoActions(embarque, embarqueId);

  const bloqueadoPorDocs = docsBloqueantes && docsFaltantes.length > 0;
  const onIrADocumentos = () => { setBlockDocsOpen(false); onNavigateTab("documentos"); };
  const onIrATracking = () => { setBlockFechaLlegadaOpen(false); onNavigateTab("tracking"); };
  const onIrACierre = () => onNavigateTab("cierre");

  return (
    <>
      <DetailHeader
        backTo={volver}
        backLabel="Volver a Embarques"
        title={labelExpediente(embarque.expediente, embarque.id, embarque.estado)}
        badge={
          <>
            <EmbarqueStatusChip
              estado={estadoVisual}
              modo={embarque.modo}
              tieneProforma={embarque.tiene_proforma}
              cobroStatus={embarque.cobro_cliente_status as "pendiente" | "parcial" | "pagado" | null | undefined}
            />
            <EmbarqueBadgeAdmin embarqueId={embarqueId} estado={estadoVisual} onIrACierre={onIrACierre} />
            <EstadoDivergenteHint estadoVisual={estadoVisual} estadoGuardado={embarque.estado} />
          </>
        }
        subtitle={
          <>
            <span>{toTitleCase(embarque.cliente_nombre)}</span>
            <span aria-hidden className="mx-1.5 opacity-60">·</span>
            {embarque.cotizacion_id ? (
              !puedeConsultarCotizacion ? (
                <span className="text-body-sm">Cotización de origen vinculada · Sin acceso</span>
              ) : cotizacionOrigen.isLoading ? (
                <span role="status" className="text-body-sm">Consultando cotización de origen…</span>
              ) : cotizacionOrigen.isError ? (
                <Button type="button" variant="link" size="sm" className="h-auto p-0"
                  onClick={() => void cotizacionOrigen.refetch()}>
                  Reintentar consulta de cotización
                </Button>
              ) : cotizacionOrigen.data ? (
                <Link
                  to={`/cotizaciones/${embarque.cotizacion_id}`}
                  className="text-body-sm hover:text-foreground hover:underline"
                >
                  Cotización origen: {cotizacionOrigen.data}
                </Link>
              ) : (
                <span className="text-body-sm">Cotización origen no disponible</span>
              )
            ) : (
              <Hint label="Embarque anterior sin cotización vinculada">
                <span className="text-body-sm text-warning">
                  Sin cotización vinculada
                </span>
              </Hint>
            )}
          </>
        }
        trailing={
          <EmbarqueDetalleHeaderActions
            contexto={{
              expediente: labelExpediente(embarque.expediente, embarque.id, embarque.estado),
              estadoVisual, siguienteEstado, canEdit, embarqueId, etd: embarque.etd,
            }}
            estado={{
              avanzandoEstado: avanzarEstado.isPending,
              trackingPending,
              tieneLinkActivo,
              puedeReabrir,
              reabriendoEstado: reabrirEmbarque.isPending,
              docsFaltantes,
              bloqueadoPorDocs,
              faltantesConfirmado, sinVerificar,
              cancelandoEmbarque: avanzarEstado.isPending,
              tieneDeudaPendiente,
            }}
            cierre={{ cierreEsSiguiente, rolPuedeCerrar, cierrePuedeAvanzar, cierreMotivoBloqueo }}
            extra={canEdit && <CartaEncomiendaButton embarque={embarque} />}
            acciones={{
              onAvanzarEstado: () => {
                if (sinVerificar) return;
                if (siguienteEstado === "Entregado") setCapturaEntrega(true);
                else void handleAvanzarEstado();
              },
              onCompartirTracking,
              onRevocarTracking,
              onAbrirEliminar,
              onAbrirDuplicar,
              confirmarSalida,
              onReabrir: handleReabrir,
              onIrACierre,
              onIrADocumentos,
              onCancelar: handleCancelar,
            }}
          />
        }
      />
      <AvisoVerificacionDocumental estado={sinVerificar} />
      <SalidaPendienteAlert estado={embarque.estado} etd={embarque.etd} />
      {capturaEntrega && <ConfirmarFechaEntrega
        fechaLlegada={embarque.fecha_llegada_real ?? undefined}
        isPending={avanzarEstado.isPending} sinVerificar={sinVerificar}
        cerrar={() => setCapturaEntrega(false)}
        confirmar={async (fecha) => {
          if (sinVerificar) return;
          await handleAvanzarEstado(fecha);
          setCapturaEntrega(false);
        }}
      />}

      <EmbarqueHeaderDialogs
        siguienteEstado={siguienteEstado}
        warnCierreOpen={warnCierreOpen}
        onWarnCierreOpenChange={setWarnCierreOpen}
        onConfirmarCierreSinProforma={confirmarCierreSinProforma}
        conceptosSinProforma={conceptosSinProforma}
        docsFaltantes={docsFaltantes} sinVerificar={sinVerificar}
        warnDocsOpen={warnDocsOpen}
        onWarnDocsOpenChange={setWarnDocsOpen}
        blockDocsOpen={blockDocsOpen}
        onBlockDocsOpenChange={setBlockDocsOpen}
        onConfirmarAvanceConDocsPendientes={confirmarAvanceConDocsPendientes}
        onIrADocumentos={onIrADocumentos}
        blockFechaLlegadaOpen={blockFechaLlegadaOpen}
        onBlockFechaLlegadaOpenChange={setBlockFechaLlegadaOpen}
        onIrATracking={onIrATracking}
      />
    </>
  );
}
