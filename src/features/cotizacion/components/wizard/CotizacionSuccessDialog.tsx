/**
 * Dialog post-guardado del wizard de cotización (P0 — v13.293.0).
 * Presenta al usuario 4 acciones claras después de crear/actualizar una
 * cotización, en vez de dejarlo huérfano en la pantalla de detalle.
 */
import { CheckCircle2, Send, Copy, Truck, List, BookmarkPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { dialogSize } from "@/components/shared/utils/dialogTokens";
import { cn } from "@/lib/utils";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  folio?: string | null;
  onEnviarProforma: () => void;
  onDuplicar: () => void;
  onCrearEmbarque: () => void;
  onIrAlListado: () => void;
  onVerDetalle: () => void;
  /** P2 (v13.295.0) — opcional; si se pasa, muestra "Guardar como plantilla". */
  onGuardarComoPlantilla?: () => void;
  /**
   * R215-COT-01: estado real de la cotización guardada. Sólo `Aceptada` (o
   * `En operación`) puede iniciar la conversión a embarque; en Borrador el
   * backend la rechaza al final del asistente, así que ni se ofrece.
   */
  estado?: string | null;
  /**
   * Capability `CREAR_EMBARQUE_DESDE_COTIZACION` (espejo de
   * `crear_embarque_borrador_core`). Sin ella el diálogo no ofrece el atajo:
   * el backend rechazaría la creación con 42501.
   */
  puedeCrearEmbarqueRol?: boolean;
}

const ESTADOS_CONVERTIBLES = ["Aceptada", "En operación"];

export function CotizacionSuccessDialog({
  open, onOpenChange, folio,
  onEnviarProforma, onDuplicar, onCrearEmbarque, onIrAlListado, onVerDetalle,
  onGuardarComoPlantilla, estado, puedeCrearEmbarqueRol = false,
}: Props) {
  const cotizacionAceptada = ESTADOS_CONVERTIBLES.includes(estado ?? "");
  const puedeCrearEmbarque = puedeCrearEmbarqueRol && cotizacionAceptada;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(dialogSize.md, "max-h-[92dvh] overflow-y-auto overscroll-contain")}>
        <DialogHeader>
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/15 mb-2">
            <CheckCircle2 className="h-6 w-6 text-success" aria-hidden />
          </div>
          <DialogTitle className="text-center">Cotización guardada</DialogTitle>
          <DialogDescription className="text-center">
            {folio ? <>Folio <span className="font-mono font-semibold">{folio}</span>. ¿Qué sigue?</> : "¿Qué sigue?"}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
          <Button variant="default" onClick={onEnviarProforma} className="justify-start">
            <Send className="size-4 mr-2" /> Enviar cotización
          </Button>
          {puedeCrearEmbarque ? (
            <Button variant="outline" onClick={onCrearEmbarque} className="justify-start">
              <Truck className="size-4 mr-2" /> Crear embarque
            </Button>
          ) : (
            <Button variant="outline" onClick={onVerDetalle} className="h-auto min-h-10 justify-start whitespace-normal text-left">
              <Truck className="size-4 mr-2" /> {cotizacionAceptada ? "Ver estado del embarque" : "Ver cotización y aceptar"}
            </Button>
          )}
          <Button variant="outline" onClick={onDuplicar} className="justify-start">
            <Copy className="size-4 mr-2" /> Duplicar
          </Button>
          <Button variant="outline" onClick={onIrAlListado} className="justify-start">
            <List className="size-4 mr-2" /> Ver listado
          </Button>
        </div>

        {!puedeCrearEmbarque && (
          <p className="pt-1 text-center text-label text-muted-foreground">
            {cotizacionAceptada
              ? "Consulta en el detalle si se generó un embarque en borrador para revisión de Operaciones."
              : "Al aceptar la cotización, puede generarse un embarque en borrador para que Operaciones lo revise y confirme."}
            {" Si no se genera, un usuario con permiso puede elegir «Crear embarque» en el detalle. Si cotizaste a un prospecto, primero conviértelo en cliente."}
          </p>
        )}

        {onGuardarComoPlantilla && (
          <div className="pt-1">
            <Button variant="ghost" onClick={onGuardarComoPlantilla} className="w-full text-body">
              <BookmarkPlus className="size-4 mr-2" /> Guardar como plantilla
            </Button>
          </div>
        )}

        <div className="pt-1">
          <Button variant="ghost" onClick={onVerDetalle} className="w-full text-body">
            Ir al detalle de la cotización
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
