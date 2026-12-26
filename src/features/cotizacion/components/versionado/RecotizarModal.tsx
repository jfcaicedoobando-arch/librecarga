/**
 * Modal: re-cotizar una cotización ya aceptada (Fase 2).
 *
 * Pide motivo obligatorio + confirmación tipeada "RECOTIZAR" para evitar
 * pérdidas accidentales del histórico aceptado por el cliente.
 */
import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useRecotizarCotizacion } from "@/features/cotizacion/hooks/useVersionadoCotizacion";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cotizacionId: string;
  versionActual: number;
  onSuccess?: () => void;
}

export function RecotizarModal({
  open,
  onOpenChange,
  cotizacionId,
  versionActual,
  onSuccess,
}: Props) {
  const [motivo, setMotivo] = useState("");
  const [confirmacion, setConfirmacion] = useState("");
  const mut = useRecotizarCotizacion();

  const canSubmit = motivo.trim().length >= 5 && confirmacion === "RECOTIZAR";

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setMotivo("");
      setConfirmacion("");
    }
    onOpenChange(next);
  };

  const handleSubmit = async () => {
    if (!canSubmit || mut.isPending) return;
    try {
      await mut.mutateAsync({ cotizacionId, motivo });
    } catch {
      // El hook muestra el error. Conserva la captura para reintentar.
      return;
    }
    handleOpenChange(false);
    onSuccess?.();
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleOpenChange}
      busy={mut.isPending}
      isDirty={motivo.trim().length > 0 || confirmacion.trim().length > 0}
      icon={RefreshCw}
      title={`Re-cotizar (crear v${versionActual + 1})`}
      description={`La versión actual (v${versionActual}) quedará archivada como referencia histórica. El cliente deberá aceptar la nueva versión.`}
      size="2xl"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => handleOpenChange(false)} disabled={mut.isPending} />
          <Button onClick={handleSubmit} disabled={!canSubmit || mut.isPending} loading={mut.isPending}>
            {mut.isPending ? "Re-cotizando…" : "Confirmar re-cotización"}
          </Button>
        </>
      }
    >
      <Alert variant="destructive">
        <AlertDescription>
          La versión aceptada se conserva intacta para reconciliación. Esta
          acción no afecta embarques ya creados.
        </AlertDescription>
      </Alert>

      <div className="space-y-3">
        <div>
          <Label htmlFor="motivo-recotizar">Motivo (mínimo 5 caracteres)</Label>
          <Textarea
            id="motivo-recotizar"
            value={motivo}
            disabled={mut.isPending}
            onChange={(e) => setMotivo(e.target.value)}
            placeholder="Ej. Cliente solicitó cambio de origen y nueva tarifa naviera."
            rows={3}
          />
        </div>
        <div>
          <Label htmlFor="conf-recotizar">
            Escribe <strong>RECOTIZAR</strong> para confirmar
          </Label>
          <Input
            id="conf-recotizar"
            value={confirmacion}
            disabled={mut.isPending}
            onChange={(e) => setConfirmacion(e.target.value)}
            placeholder="RECOTIZAR"
          />
        </div>
      </div>
    </FormDialogShell>
  );
}
