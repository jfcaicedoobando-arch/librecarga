/** Confirmación "Cancelar anticipo" (QW6). FormDialogShell + motivo + RPC cancelar_anticipo_proveedor. */
import { useState } from "react";
import { Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { useCancelarAnticipo } from "@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations";
import { formatCurrencySafe, formatFechaDia } from "@/lib/formatters";
import { notifyWarning } from "@/lib/ui/appFeedback";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  anticipo: AnticipoProveedorRow | null;
}

export function CancelarAnticipoDialog({ open, onOpenChange, anticipo }: Props) {
  const [motivo, setMotivo] = useState("");
  const cancelar = useCancelarAnticipo();

  const handleOpenChange = (o: boolean) => {
    if (!o && cancelar.isPending) return;
    if (!o) setMotivo("");
    onOpenChange(o);
  };

  const handleConfirm = async () => {
    if (!anticipo || cancelar.isPending) return;
    if (motivo.trim().length < 3) {
      notifyWarning(undefined, {
        title: "Indica un motivo",
        description: "Escribe un motivo de al menos 3 caracteres para anular el registro del anticipo.",
      });
      return;
    }
    try {
      await cancelar.mutateAsync({ id: anticipo.id, motivo: motivo.trim() });
      handleOpenChange(false);
    } catch {
      // El toast de error ya lo emite useCancelarAnticipo.
    }
  };

  if (!anticipo) return null;

  const montoTexto = formatCurrencySafe(anticipo.monto, anticipo.moneda ?? "MXN");
  const fechaTexto = formatFechaDia(anticipo.fecha_anticipo);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={handleOpenChange}
      isDirty={motivo.trim().length > 0}
      busy={cancelar.isPending}
      icon={Ban}
      title="¿Anular el registro de este anticipo?"
      description={
        <>
          El anticipo de {anticipo.proveedor_nombre ?? "este proveedor"} por{" "}
          <strong className="font-medium text-foreground">{montoTexto}</strong>{" "}
          del <strong className="font-medium text-foreground">{fechaTexto}</strong>{" "}
          quedará cancelado y ya no podrá aplicarse a facturas.{" "}
          Se anulará también su movimiento bancario en el ERP; esto no devuelve dinero en el banco.
          Si el proveedor regresó el dinero, usa “Registrar devolución”. Esta anulación no se puede deshacer desde la interfaz.
        </>
      }
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => handleOpenChange(false)} disabled={cancelar.isPending}>
            Volver
          </FormDialogCancelarBoton>
          <Button
            variant="destructive"
            onClick={() => void handleConfirm()}
            disabled={cancelar.isPending || motivo.trim().length < 3}
            loading={cancelar.isPending}
          >
            {cancelar.isPending ? "Anulando…" : "Anular registro"}
          </Button>
        </>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="cancel-motivo">Motivo de anulación (mínimo 3 caracteres)</Label>
        <Textarea
          id="cancel-motivo"
          rows={3}
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          disabled={cancelar.isPending}
          placeholder="Ej. Registrado por error, duplicado…"
        />
      </div>
    </FormDialogShell>
  );
}
