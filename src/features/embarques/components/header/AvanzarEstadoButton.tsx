/**
 * Botón "Avanzar a <siguiente estado>" del header de embarque.
 * v13.232.0 · Migrado a `ConfirmActionDialog` (Lote 7d.2).
 */
import { useState } from "react";
import { ChevronRight, FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { labelEstadoEmbarque } from "@/features/embarques/constants/estadoEmbarqueLabels";
import { diffDiasCalendario } from "@/lib/date/dateOnly";
import { formatDate } from "@/lib/formatters";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";
import { AvisoVerificacionDocumental } from "../tabDocumentos/AvisoVerificacionDocumental";

interface Props {
  estadoVisual: string;
  etd?: string | null;
  siguienteEstado: string;
  avanzandoEstado: boolean;
  bloqueadoPorDocs: boolean;
  docsFaltantes: string[];
  sinVerificar?: VerificacionDocumentalPendiente;
  cierreBloqueadoPorChecklist: boolean;
  /** v13.823.366 — Faltantes para pasar a Confirmado (preflight). */
  faltantesConfirmado?: string[];
  onIrAEditar?: () => void;
  onAvanzarEstado: () => void;
  onIrACierre: () => void;
  onIrADocumentos: () => void;
}

export function AvanzarEstadoButton({
  estadoVisual, siguienteEstado, avanzandoEstado, etd,
  bloqueadoPorDocs, docsFaltantes, cierreBloqueadoPorChecklist, sinVerificar,
  faltantesConfirmado = [], onIrAEditar,
  onAvanzarEstado, onIrACierre, onIrADocumentos,
}: Props) {
  const [dialogOpen, setDialogOpen] = useState(false);
  const siguienteLabel = labelEstadoEmbarque(siguienteEstado);
  const actualLabel = labelEstadoEmbarque(estadoVisual);
  const etdFutura = siguienteEstado === "En Tránsito" && !!etd && diffDiasCalendario(new Date(), etd) > 0;

  // v13.142.5 — Cuando faltan docs, el botón NO se deshabilita: abre un
  // AlertDialog explicativo. Esto reemplaza el tooltip (invisible en móvil).
  if (bloqueadoPorDocs) {
    return (
      <>
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" disabled={avanzandoEstado} onClick={() => setDialogOpen(true)}>
                <ChevronRight className="h-4 w-4 mr-1" />
                Avanzar a {siguienteLabel}
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              <p className="text-body-sm">Faltan documentos para pasar a {siguienteLabel}</p>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
        <ConfirmActionDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title="No se puede avanzar"
          titleIcon={<FileWarning className="h-5 w-5 text-destructive" aria-hidden />}
          titleDestructive
          confirmLabel="Ir a Documentos"
          cancelLabel="Cerrar"
          onConfirm={() => { setDialogOpen(false); onIrADocumentos(); }}
          description={
            <div className="space-y-2">
              <p>Para pasar a <strong>{siguienteLabel}</strong> es obligatorio tener cargados (o marcados como "No aplica") estos documentos:</p>
              <ul className="list-disc list-inside text-body">
                {docsFaltantes.map((d) => <li key={d}>{d}</li>)}
              </ul>
            </div>
          }
        />
      </>
    );
  }

  // v13.823.366 — Preflight: si faltan datos mínimos (shipper, consignatario,
  // ETD, ETA, transportista…), no abrimos el diálogo genérico de confirmación:
  // el servidor lo rechazaría de todos modos. Mismo patrón que el de documentos.
  if (faltantesConfirmado.length > 0) {
    return (
      <>
        <Button size="sm" disabled={avanzandoEstado} onClick={() => setDialogOpen(true)}>
          <ChevronRight className="h-4 w-4 mr-1" />
          Avanzar a {siguienteLabel}
        </Button>
        <ConfirmActionDialog
          open={dialogOpen}
          onOpenChange={setDialogOpen}
          title="Falta información para confirmar"
          titleIcon={<FileWarning className="h-5 w-5 text-destructive" aria-hidden />}
          titleDestructive
          confirmLabel="Editar datos"
          cancelLabel="Cerrar"
          onConfirm={() => { setDialogOpen(false); onIrAEditar?.(); }}
          description={
            <div className="space-y-2">
              <p>Para pasar a <strong>{siguienteLabel}</strong> hay que capturar primero:</p>
              <ul className="list-disc list-inside text-body">
                {faltantesConfirmado.map((f) => <li key={f}>{f}</li>)}
              </ul>
            </div>
          }
        />
      </>
    );
  }

  if (cierreBloqueadoPorChecklist) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="sm" onClick={onIrACierre} disabled={avanzandoEstado}>
              <ChevronRight className="h-4 w-4 mr-1" />
              Revisar pendientes de cierre
            </Button>
          </TooltipTrigger>
          <TooltipContent>
            <p className="text-body-sm">Hay pendientes administrativos.</p>
            <p className="text-body-sm font-medium">Abre la pestaña Cierre.</p>
          </TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <>
      <Button
        size="sm"
        disabled={avanzandoEstado || !!sinVerificar}
        onClick={() => {
          if (siguienteEstado === "Entregado") onAvanzarEstado();
          else setDialogOpen(true);
        }}
      >
        <ChevronRight className="h-4 w-4 mr-1" />
        Avanzar a {siguienteLabel}
      </Button>
      <ConfirmActionDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        title={siguienteEstado === "En Tránsito" ? "Confirmar salida real" : "Confirmar cambio de estado"}
        confirmLabel={siguienteEstado === "En Tránsito" ? "Confirmar salida real" : "Confirmar"}
        isPending={avanzandoEstado}
        confirmDisabled={!!sinVerificar}
        onConfirm={() => { setDialogOpen(false); onAvanzarEstado(); }}
        description={
          <div className="space-y-2">
            {siguienteEstado === "En Tránsito" ? (
              <p>Confirma que el transporte ya salió realmente. Se registrará el estado <strong>{siguienteLabel}</strong> y el evento de salida con tu usuario y la hora de confirmación, y se generará el aviso al cliente.</p>
            ) : (
              <p>¿Estás seguro de cambiar el estado de <strong>{actualLabel}</strong> a <strong>{siguienteLabel}</strong>? Esta acción quedará registrada en la bitácora.</p>
            )}
            {etdFutura && (
              <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-2 text-foreground">
                La salida estimada (ETD) es el {formatDate(etd!, "dd/MM/yyyy")}, una fecha futura. Confirma sólo si ya verificaste la salida real; la ETD seguirá siendo una fecha estimada.
              </p>
            )}
          </div>
        }
      >
        {sinVerificar && <AvisoVerificacionDocumental estado={sinVerificar} />}
      </ConfirmActionDialog>
    </>
  );
}
