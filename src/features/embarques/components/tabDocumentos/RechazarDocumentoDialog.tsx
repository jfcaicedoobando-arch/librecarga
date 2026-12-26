/**
 * Diálogo de rechazo de un documento del embarque (O5.3).
 * Quien revisa explica por qué el archivo no sirve; el documento vuelve a
 * quedar como faltante y se notifica a quien abrió el embarque.
 */
import { useState } from "react";
import { XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  documentoNombre: string;
  pendiente: boolean;
  onConfirm: (motivo: string) => Promise<boolean>;
}

const MIN_MOTIVO = 10;

export function RechazarDocumentoDialog({
  open, onOpenChange, documentoNombre, pendiente, onConfirm,
}: Props) {
  const [motivo, setMotivo] = useState("");
  const [fallo, setFallo] = useState(false);
  const valido = motivo.trim().length >= MIN_MOTIVO;

  const cerrar = () => {
    if (pendiente) return;
    setMotivo("");
    setFallo(false);
    onOpenChange(false);
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(v) => { if (!v) cerrar(); }}
      icon={XCircle}
      title={`Rechazar "${documentoNombre}"`}
      description="Se quitará el archivo adjunto, el documento volverá a contar como faltante y se avisará a quien abrió el embarque."
      size="md"
      busy={pendiente}
      isDirty={motivo.trim().length > 0}
      footer={(
        <>
          <FormDialogCancelarBoton onCancelar={cerrar} disabled={pendiente} />
          <Button
            variant="destructive"
            disabled={pendiente || !valido}
            onClick={async () => {
              setFallo(false);
              if (await onConfirm(motivo.trim())) cerrar();
              else setFallo(true);
            }}
          >
            {pendiente ? "Rechazando…" : "Rechazar documento"}
          </Button>
        </>
      )}
    >
      <FormDialogSection title="Motivo del rechazo" cols={1}>
        <div className="space-y-2">
          <Label htmlFor="motivo-rechazo-documento">
            Explica el motivo (mín. {MIN_MOTIVO} caracteres)
          </Label>
          <Textarea
            id="motivo-rechazo-documento"
            rows={4}
            disabled={pendiente}
            value={motivo}
            onChange={(e) => setMotivo(e.target.value)}
            aria-describedby="motivo-rechazo-contador"
            placeholder="Ej. El BL está ilegible y no coincide el número de contenedor."
          />
          <p id="motivo-rechazo-contador" className="text-body-sm text-muted-foreground tabular-nums">
            {motivo.trim().length}/{MIN_MOTIVO} caracteres mínimos
          </p>
        </div>
        {fallo && <p role="alert" className="text-body-sm text-destructive">No pudimos rechazar el documento. Conservamos el motivo para que puedas reintentar.</p>}
      </FormDialogSection>
    </FormDialogShell>
  );
}
