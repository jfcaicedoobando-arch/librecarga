import { Textarea } from "@/components/ui/textarea";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { FormField } from "@/components/shared/FormField";
import { aNumero } from "@/features/crm/services/pricing/tiposPricing";
import { CampoTexto } from "./CamposPricing";
import type { DatosSolicitud } from "./SolicitudPricingCampos";

interface Props {
  datos: DatosSolicitud;
  set: <K extends keyof DatosSolicitud>(campo: K, valor: DatosSolicitud[K]) => void;
  disabled?: boolean;
}

export function CamposAlmacenaje({ datos, set, disabled }: Props) {
  return (
    <FormDialogSection title="Almacenaje" description="Fechas estimadas para cotizar la estadía con el almacén proveedor.">
      <CampoTexto id="pr-alm-ingreso" label="Ingreso estimado" type="date" required disabled={disabled}
        value={datos.almacenaje_fecha_ingreso} onChange={(v) => set("almacenaje_fecha_ingreso", v || null)} />
      <CampoTexto id="pr-alm-salida" label="Salida estimada" type="date" required disabled={disabled}
        value={datos.almacenaje_fecha_salida} onChange={(v) => set("almacenaje_fecha_salida", v || null)} />
      <CampoTexto id="pr-alm-cantidad" label="Cantidad para almacenaje" type="number" required disabled={disabled}
        value={datos.almacenaje_cantidad} onChange={(v) => set("almacenaje_cantidad", aNumero(v))} />
      <div className="col-span-full">
        <FormField label="Notas para el almacén" htmlFor="pr-alm-notas">
          <Textarea id="pr-alm-notas" value={datos.almacenaje_notas ?? ""} disabled={disabled} maxLength={500}
            placeholder="Presentación, apilabilidad o condiciones que debe considerar el proveedor"
            onChange={(e) => set("almacenaje_notas", e.target.value || null)} />
        </FormField>
      </div>
    </FormDialogSection>
  );
}
