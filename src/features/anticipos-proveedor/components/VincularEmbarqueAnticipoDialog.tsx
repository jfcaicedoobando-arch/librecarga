/**
 * Dialog "Vincular embarque" de un anticipo ya registrado.
 * Sirve para ligar, corregir o quitar el expediente al que corresponde el
 * dinero adelantado. No se permite en anticipos cancelados (lo valida la RPC).
 */
import { useEffect, useState } from "react";
import { Ship } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { EmbarqueAnticipoPicker } from "./EmbarqueAnticipoPicker";
import { useVincularAnticipoEmbarque } from "@/features/anticipos-proveedor/hooks/useAnticipoProveedorMutations";
import type { AnticipoProveedorRow } from "@/features/anticipos-proveedor/hooks/useAnticiposProveedor";

interface Props {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  anticipo: AnticipoProveedorRow | null;
}

export function VincularEmbarqueAnticipoDialog({ open, onOpenChange, anticipo }: Props) {
  const vincular = useVincularAnticipoEmbarque();
  const [embarqueId, setEmbarqueId] = useState<string | null>(null);
  const [expediente, setExpediente] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setEmbarqueId(anticipo?.embarque_id ?? null);
    setExpediente(anticipo?.embarque_expediente ?? null);
  }, [open, anticipo]);

  const onSubmit = async () => {
    if (!anticipo || vincular.isPending) return;
    try {
      await vincular.mutateAsync({ id: anticipo.id, embarqueId });
      onOpenChange(false);
    } catch { /* El hook `useVincularAnticipoEmbarque` notifica el error real. */ }
  };

  const sinCambios = (anticipo?.embarque_id ?? null) === embarqueId;

  const footer = (
    <>
      <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={vincular.isPending} />
      <Button onClick={onSubmit} disabled={sinCambios} loading={vincular.isPending}>
        {vincular.isPending ? "Guardando…" : embarqueId ? "Vincular al embarque" : "Desvincular del embarque"}
      </Button>
    </>
  );

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={!sinCambios}
      busy={vincular.isPending}
      icon={Ship}
      title="Vincular anticipo a un embarque"
      description="Indica el expediente al que corresponde el anticipo para vincularlo después con la factura del proveedor. Desvincularlo sólo retira esta referencia; no elimina el embarque ni el anticipo."
      size="md"
      footer={footer}
    >
      <FormDialogSection title="Embarque" cols={1}>
        <EmbarqueAnticipoPicker
          value={embarqueId}
          expediente={expediente}
          onChange={(id, exp) => { setEmbarqueId(id); setExpediente(exp); }}
        />
        <p className="text-label text-muted-foreground">
          Es informativo: no bloquea a qué factura se aplica el anticipo, sólo avisa si no coinciden.
        </p>
      </FormDialogSection>
    </FormDialogShell>
  );
}
