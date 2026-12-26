import { useState } from "react";
import { XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { MOTIVO_RECHAZO_MAX, MOTIVO_RECHAZO_MIN, motivoRechazoValido } from "../../domain/demorasAutorizacion";

interface Props { descripcion: string; busy: boolean; onClose: () => void; onReject: (motivo: string) => void }

export function RechazarDemoraDialog({ descripcion, busy, onClose, onReject }: Props) {
  const [motivo, setMotivo] = useState("");
  const valido = motivoRechazoValido(motivo);
  return <FormDialogShell open onOpenChange={(open) => { if (!open) onClose(); }} icon={XCircle}
    title="Rechazar demora" size="md" busy={busy} isDirty={motivo.length > 0} formId="rechazar-demora"
    onSubmit={(e) => { e.preventDefault(); if (valido && !busy) onReject(motivo.trim()); }}
    footer={<>
      <FormDialogCancelarBoton onCancelar={onClose} disabled={busy} />
      <Button type="submit" form="rechazar-demora" variant="destructive" disabled={!valido} loading={busy}>
        Rechazar demora
      </Button>
    </>}>
    <FormDialogSection title={descripcion} flat>
      <p className="text-body-sm text-muted-foreground">El cargo se enviará a la papelera con el motivo que escribas.</p>
      <Label htmlFor="motivo-rechazo-demora">Motivo del rechazo</Label>
      <Textarea id="motivo-rechazo-demora" value={motivo} onChange={(e) => setMotivo(e.target.value)}
        maxLength={MOTIVO_RECHAZO_MAX} disabled={busy} />
      <p className="text-label text-muted-foreground">
        Mínimo {MOTIVO_RECHAZO_MIN} caracteres · {motivo.trim().length}/{MOTIVO_RECHAZO_MAX}
      </p>
    </FormDialogSection>
  </FormDialogShell>;
}
