/**
 * Diálogo de alta/edición de agente aduanal (nombre completo + patente).
 */
import { Stamp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { patenteValida, type AgenteAduanalInput } from "@/features/costeo/services/agentesAduanales";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  editando: boolean;
  form: AgenteAduanalInput;
  setForm: (f: AgenteAduanalInput) => void;
  intentoEnvio: boolean;
  isDirty: boolean;
  isPending: boolean;
  onSubmit: (e: React.FormEvent) => void;
}

export function AgenteAduanalFormDialog({
  open, onOpenChange, editando, form, setForm, intentoEnvio, isDirty, isPending, onSubmit,
}: Props) {
  const nombreInvalido = intentoEnvio && !form.nombre_completo.trim();
  const patenteInvalida = intentoEnvio && !patenteValida(form.patente);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={isPending}
      isDirty={isDirty}
      icon={Stamp}
      title={editando ? "Editar agente aduanal" : "Nuevo agente aduanal"}
      description="Nombre y número de patente que aparecerán en la carta encomienda."
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button type="submit" form="agente-aduanal-form" disabled={isPending} loading={isPending}>
            {editando ? "Actualizar" : "Guardar"}
          </Button>
        </>
      }
    >
      <form id="agente-aduanal-form" noValidate onSubmit={onSubmit} className="space-y-4">
        <FormDialogSection cols={1} flat>
          <div>
            <Label htmlFor="aa-nombre">Nombre completo *</Label>
            <Input
              id="aa-nombre"
              value={form.nombre_completo}
              placeholder="Ej. MANUEL LORENZO HERNANDEZ GUTIERREZ"
              aria-invalid={nombreInvalido || undefined}
              aria-describedby={nombreInvalido ? "aa-nombre-error" : undefined}
              className={nombreInvalido ? "border-destructive" : undefined}
              onChange={(e) => setForm({ ...form, nombre_completo: e.target.value })}
            />
            {nombreInvalido && (
              <p id="aa-nombre-error" role="alert" className="mt-1 text-body-sm text-destructive">
                Captura el nombre completo del agente aduanal.
              </p>
            )}
          </div>
          <div>
            <Label htmlFor="aa-patente">Número de patente *</Label>
            <Input
              id="aa-patente"
              value={form.patente}
              inputMode="numeric"
              maxLength={4}
              placeholder="Ej. 3750"
              aria-invalid={patenteInvalida || undefined}
              aria-describedby={patenteInvalida ? "aa-patente-error" : undefined}
              className={patenteInvalida ? "border-destructive" : undefined}
              onChange={(e) => setForm({ ...form, patente: e.target.value.replace(/\D/g, "").slice(0, 4) })}
            />
            {patenteInvalida && (
              <p id="aa-patente-error" role="alert" className="mt-1 text-body-sm text-destructive">
                La patente debe tener exactamente 4 dígitos.
              </p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <Switch id="aa-activo" checked={form.activo} onCheckedChange={(v) => setForm({ ...form, activo: v })} />
            <Label htmlFor="aa-activo">Activo (aparece al capturar embarques)</Label>
          </div>
        </FormDialogSection>
      </form>
    </FormDialogShell>
  );
}
