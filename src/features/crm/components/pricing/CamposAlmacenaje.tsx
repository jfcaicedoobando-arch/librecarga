import { Textarea } from "@/components/ui/textarea";
import { FormDialogSection } from "@/components/shared/FormDialogSection";
import { FormField } from "@/components/shared/FormField";
import { aNumero } from "@/features/crm/services/pricing/tiposPricing";
import { CampoFecha, CampoTexto } from "./CamposPricing";
import type { DatosSolicitud } from "./SolicitudPricingCampos";

interface Props {
  datos: DatosSolicitud;
  set: <K extends keyof DatosSolicitud>(campo: K, valor: DatosSolicitud[K]) => void;
  disabled?: boolean;
  onFechaInvalidaChange?: (campo: string, invalid: boolean) => void;
}

export function CamposAlmacenaje({ datos, set, disabled, onFechaInvalidaChange }: Props) {
  return (
    <FormDialogSection title="Almacenaje" description="Fechas estimadas para cotizar la estadía con el almacén proveedor.">
      <CampoFecha id="pr-alm-ingreso" label="Ingreso estimado" required disabled={disabled}
        calendarMax={datos.almacenaje_fecha_salida || undefined}
        onInvalidChange={onFechaInvalidaChange ? (inv) => onFechaInvalidaChange("ingreso", inv) : undefined}
        value={datos.almacenaje_fecha_ingreso} onChange={(v) => set("almacenaje_fecha_ingreso", v || null)} />
      <CampoFecha id="pr-alm-salida" label="Salida estimada" required disabled={disabled}
        calendarMin={datos.almacenaje_fecha_ingreso || undefined}
        onInvalidChange={onFechaInvalidaChange ? (inv) => onFechaInvalidaChange("salida", inv) : undefined}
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
