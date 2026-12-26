/**
 * Alta provisional de un agente desde Nueva tarifa. Crea el proveedor en estado
 * provisional + el agente ligado; Contabilidad lo aprueba después.
 */
import { UserPlus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useAgenteProvisionalDialog } from "@/features/costeo/hooks/useAgenteProvisionalDialog";

interface Props {
  onCreado: (agenteId: string) => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  hideTrigger?: boolean;
}

export function AgenteProvisionalDialog({ onCreado, open: openProp, onOpenChange, hideTrigger }: Props) {
  const { open, setOpen, f, setF, crear, puede } = useAgenteProvisionalDialog(
    onCreado,
    openProp !== undefined ? { open: openProp, onOpenChange } : undefined,
  );
  const campo = (k: keyof typeof f, label: string, ph?: string) => (
    <div>
      <Label htmlFor={`ag-prov-${k}`}>{label}</Label>
      <Input id={`ag-prov-${k}`} value={f[k]} placeholder={ph}
        onChange={(e) => setF({ ...f, [k]: e.target.value })} />
    </div>
  );

  return (
    <>
      {!hideTrigger && (
        <Button type="button" variant="ghost" size="sm"
          className="mt-1 min-h-11 px-1 text-label text-muted-foreground md:h-7 md:min-h-0" onClick={() => setOpen(true)}>
          <Plus className="mr-1 size-3" /> Agente provisional
        </Button>
      )}
      <FormDialogShell
        open={open}
        onOpenChange={setOpen}
        isDirty={Object.values(f).some((v) => v.trim().length > 0)}
        busy={crear.isPending}
        icon={UserPlus}
        title="Agente provisional"
        description="Úsalo para capturar la tarifa ahora. Contabilidad completará sus datos y lo aprobará como proveedor."
        size="sm"
        footer={
          <>
            <FormDialogCancelarBoton onCancelar={() => setOpen(false)} disabled={crear.isPending} />
            <Button type="button" disabled={!puede} loading={crear.isPending} onClick={() => crear.mutate()}>Guardar</Button>
          </>
        }
      >
        <div className="space-y-3">
          {campo("nombre", "Nombre *", "Ej. Shenzhen Logistics Co.")}
          {campo("pais", "País (código)", "CN")}
          {campo("contacto", "Contacto")}
          {campo("email", "Correo")}
        </div>
      </FormDialogShell>
    </>
  );
}
