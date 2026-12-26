/**
 * Subcomponentes de botones usados por `CotizacionDetalleAcciones`.
 * Extraídos para mantener el archivo principal bajo el límite de líneas.
 */
import { useState } from "react";
import { Check, Info, Pencil, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { Link } from "react-router";
import { CrearEmbarqueConRevalidacion } from "@/features/cotizacion/components/revalidacion/CrearEmbarqueConRevalidacion";

export interface AccionesCapturaProps {
  cotizacionId: string;
  onCambiarEstado: (e: "Enviada" | "Aceptada" | "Rechazada") => void;
  puedeEnviar: boolean;
  esSolicitada: boolean;
  total: number;
}

/**
 * R-02 — Una cotización "Solicitada" (creada por el cliente desde el portal)
 * también necesita entrar a captura. R-08 — cuando el total es $0 se explica
 * por qué no se puede enviar.
 */
export function AccionesCaptura({
  cotizacionId, onCambiarEstado, puedeEnviar, esSolicitada, total,
}: AccionesCapturaProps) {
  return (
    <>
      <Button
        asChild
        variant={esSolicitada ? "default" : "outline"}
        size="sm"
      >
        <Link to={`/cotizaciones/${cotizacionId}/editar`}>
          <Pencil className="size-3.5 mr-1.5" aria-hidden />
          {esSolicitada ? "Completar cotización" : "Editar"}
        </Link>
      </Button>
      {puedeEnviar && (
        <Button
          variant={esSolicitada ? "outline" : "default"}
          size="sm"
          onClick={() => onCambiarEstado("Enviada")}
        >
          <Send className="size-3.5 mr-1.5" aria-hidden />
          Marcar como Enviada
        </Button>
      )}
      {!puedeEnviar && Number(total) <= 0 && (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-muted/60 px-2.5 py-1 text-body-sm text-muted-foreground">
          <Info className="size-3.5 shrink-0" aria-hidden />
          Agrega al menos un concepto con importe para poder enviarla.
        </span>
      )}
    </>
  );
}

export function AccionesBorradorOEnviada({
  onCambiarEstado, puedeAceptar, puedeRechazar,
}: {
  onCambiarEstado: AccionesCapturaProps["onCambiarEstado"];
  puedeAceptar: boolean;
  puedeRechazar: boolean;
}) {
  const [confirmRechazarOpen, setConfirmRechazarOpen] = useState(false);
  if (!puedeAceptar && !puedeRechazar) return null;
  return (
    <>
      {puedeRechazar && (
        <>
          <Button
            variant="outline"
            size="sm"
            className="text-destructive border-destructive/30 hover:bg-destructive/10"
            onClick={() => setConfirmRechazarOpen(true)}
          >
            <X className="size-3.5 mr-1.5" aria-hidden />
            Rechazar
          </Button>
          <ConfirmActionDialog
            open={confirmRechazarOpen}
            onOpenChange={setConfirmRechazarOpen}
            title="¿Rechazar esta cotización?"
            description="La cotización quedará marcada como rechazada."
            confirmLabel="Confirmar rechazo"
            variant="destructive"
            onConfirm={() => {
              onCambiarEstado("Rechazada");
              setConfirmRechazarOpen(false);
            }}
          />
        </>
      )}
      {puedeAceptar && (
        <Button size="sm" onClick={() => onCambiarEstado("Aceptada")}>
          <Check className="size-3.5 mr-1.5" aria-hidden />
          Aceptar
        </Button>
      )}
    </>
  );
}

export function AccionCrearEmbarque({
  cotizacionId, numContenedores, tarifaOriginalId,
}: { cotizacionId: string; tarifaOriginalId?: string | null; numContenedores: number }) {
  return (
    <CrearEmbarqueConRevalidacion
      tarifaOriginalId={tarifaOriginalId}
      cotizacionId={cotizacionId}
      numContenedores={numContenedores}
    />
  );
}
