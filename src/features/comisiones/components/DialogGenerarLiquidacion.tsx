import { useEffect, useRef, useState } from "react";
import { Banknote } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormField } from "@/components/shared/FormField";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { useGenerarLiquidacion } from "@/features/comisiones/hooks";
import { ymMx } from "@/lib/date/mx";
import type { UsuarioVendedor } from "../services/vendedoras";
import { etiquetaVendedora } from "../services/vendedorasIdentidad";
import { Alert, AlertDescription } from "@/components/ui/alert";

type VendedoraOpt = UsuarioVendedor;

export function DialogGenerarLiquidacion({
  open, onOpenChange, vendedoras,
}: { open: boolean; onOpenChange: (o: boolean) => void; vendedoras: VendedoraOpt[] }) {
  const { organizationId } = useOrganization();
  const [vendedoraId, setVendedoraId] = useState("");
  const [periodo, setPeriodo] = useState(ymMx());
  const [periodoInvalido, setPeriodoInvalido] = useState(false);
  const gen = useGenerarLiquidacion();
  const inFlightRef = useRef(false);
  useEffect(() => {
    if (!open) {
      setVendedoraId("");
      setPeriodo(ymMx());
      setPeriodoInvalido(false);
    }
  }, [open]);
  const seleccionada = vendedoras.find((v) => v.id === vendedoraId);
  const puedeGenerar = Boolean(seleccionada?.identidadResuelta && periodo && !periodoInvalido && organizationId);

  // 13.85.10 — Toasts viven en `useGenerarLiquidacion`. Aquí sólo cerramos el dialog.
  const submit = () => {
    if (!puedeGenerar || !organizationId || gen.isPending || inFlightRef.current) return;
    inFlightRef.current = true;
    gen.mutate(
      { vendedora_id: vendedoraId, periodo, organization_id: organizationId },
      {
        onSuccess: () => onOpenChange(false),
        onSettled: () => { inFlightRef.current = false; },
      },
    );
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      isDirty={Boolean(vendedoraId)}
      busy={gen.isPending}
      icon={Banknote}
      title="Generar liquidación de comisiones"
      description="Genera la liquidación de comisiones para los agentes en el período indicado."
      size="md"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={gen.isPending} />
          <Button onClick={submit} disabled={!puedeGenerar} loading={gen.isPending}>
            Generar
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="space-y-1">
          <Label htmlFor="liquidacion-vendedora">Vendedora</Label>
          <Select value={vendedoraId} onValueChange={setVendedoraId}>
            <SelectTrigger id="liquidacion-vendedora"><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>
              {vendedoras.map((v) => <SelectItem key={v.id} value={v.id} disabled={!v.identidadResuelta}>{etiquetaVendedora(v)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        {vendedoras.some((v) => !v.identidadResuelta) && (
          <Alert variant="warning"><AlertDescription>
            Hay vendedoras sin una identidad distinguible. Completa su nombre o consulta el directorio antes de generar una liquidación.
          </AlertDescription></Alert>
        )}
        <FormField label="Periodo" htmlFor="liquidacion-periodo" className="space-y-1">
          <MonthPickerMx id="liquidacion-periodo" value={periodo} onChange={setPeriodo} onInvalidChange={setPeriodoInvalido} clearable={false} max={ymMx()} />
        </FormField>
      </div>
    </FormDialogShell>
  );
}
