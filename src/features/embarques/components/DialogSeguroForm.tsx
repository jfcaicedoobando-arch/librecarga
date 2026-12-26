/**
 * Bloque R — Diálogo para crear/editar una póliza de seguro de carga.
 */
import { useEffect, useRef, useState } from "react";
import { Shield } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useCreateSeguro, useUpdateSeguro } from "@/features/embarques/hooks/useSegurosEmbarque";
import type { SeguroEmbarque, SeguroEmbarqueInput } from "@/features/embarques/services/seguros";
import { todayLocalISO } from "@/lib/date/today";
import { validarSeguroForm } from "./seguroFormValidation";
import { SeguroFormCamposPrincipales } from "./SeguroFormCamposPrincipales";
import { SeguroFormCamposAdicionales } from "./SeguroFormCamposAdicionales";
import { SeguroFacturaProveedorSelect } from "./SeguroFacturaProveedorSelect";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  embarqueId: string;
  seguro?: SeguroEmbarque | null;
  tipoCambioUsd?: number | null;
  tipoCambioEur?: number | null;
}

type FormState = Omit<SeguroEmbarqueInput, "embarque_id">;

const emptyState = (): FormState => ({
  aseguradora: "",
  numero_poliza: "",
  certificado_url: null,
  cobertura_descripcion: null,
  suma_asegurada: 0,
  deducible: 0,
  prima: 0,
  moneda: "MXN",
  vigencia_desde: todayLocalISO(),
  vigencia_hasta: todayLocalISO(),
  contacto: null,
  notas: null,
  proveedor_factura_id: null,
});

export function DialogSeguroForm({ open, onOpenChange, embarqueId, seguro, tipoCambioUsd = null, tipoCambioEur = null }: Props) {
  const [form, setForm] = useState<FormState>(emptyState());
  const [inicial, setInicial] = useState(form);
  const [sumaInvalida, setSumaInvalida] = useState(false);
  const [vigInv, setVigInv] = useState({ desde: false, hasta: false });
  const fechaInvalida = vigInv.desde || vigInv.hasta;
  const sumaRef = useRef<HTMLInputElement>(null);
  const create = useCreateSeguro(embarqueId);
  const update = useUpdateSeguro(embarqueId);
  const isEdit = Boolean(seguro);
  const busy = create.isPending || update.isPending;

  useEffect(() => {
    if (!open) return;
    const valores = seguro
        ? {
            aseguradora: seguro.aseguradora,
            numero_poliza: seguro.numero_poliza,
            certificado_url: seguro.certificado_url,
            cobertura_descripcion: seguro.cobertura_descripcion,
            suma_asegurada: seguro.suma_asegurada,
            deducible: seguro.deducible,
            prima: seguro.prima,
            moneda: seguro.moneda,
            vigencia_desde: seguro.vigencia_desde,
            vigencia_hasta: seguro.vigencia_hasta,
            contacto: seguro.contacto,
            notas: seguro.notas,
            proveedor_factura_id: seguro.proveedor_factura_id ?? null,
          }
        : emptyState();
    setInicial(valores);
    setForm(valores);
    setSumaInvalida(false);
    setVigInv({ desde: false, hasta: false });
  }, [open, seguro, embarqueId]);

  const setField = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    if (k === "suma_asegurada" && Number(v) > 0) setSumaInvalida(false);
    setForm((p) => ({ ...p, [k]: v }));
  };

  const indicarSumaRequerida = () => {
    setSumaInvalida(true);
    sumaRef.current?.focus();
  };

  const handleSubmit = async () => {
    if (busy || fechaInvalida || !validarSeguroForm(form, isEdit, indicarSumaRequerida)) return;
    try {
      if (isEdit && seguro) {
        await update.mutateAsync({ id: seguro.id, patch: form });
      } else {
        await create.mutateAsync({ ...form, embarque_id: embarqueId });
      }
      onOpenChange(false);
    } catch {
      // The mutation displays the server error. Keep the user's values and
      // dialog open; a rejected or stale selection is never a successful save.
    }
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      icon={Shield}
      title={isEdit ? "Editar póliza" : "Nueva póliza de seguro"}
      description="Datos de la aseguradora, vigencia, prima y coberturas para la carga."
      size="2xl"
      isDirty={JSON.stringify(form) !== JSON.stringify(inicial)}
      busy={busy}
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={busy} />
          <Button onClick={handleSubmit} disabled={busy || fechaInvalida} loading={busy}>{isEdit ? "Guardar cambios" : "Registrar póliza"}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <SeguroFormCamposPrincipales
          form={form} setField={setField} disabled={busy}
          onDesdeInvalidChange={(inv) => setVigInv((p) => ({ ...p, desde: inv }))}
          onHastaInvalidChange={(inv) => setVigInv((p) => ({ ...p, hasta: inv }))}
        />
        <SeguroFormCamposAdicionales form={form} setField={setField}
          sumaRequerida={!isEdit} sumaInvalida={sumaInvalida} sumaRef={sumaRef} />
        <SeguroFacturaProveedorSelect embarqueId={embarqueId} value={form.proveedor_factura_id}
          savedValue={seguro?.proveedor_factura_id} prima={form.prima} moneda={form.moneda}
          seguroId={seguro?.id ?? null} tipoCambioUsd={tipoCambioUsd} tipoCambioEur={tipoCambioEur} open={open}
          onChange={(id) => setField("proveedor_factura_id", id)} />
      </div>
    </FormDialogShell>
  );
}
