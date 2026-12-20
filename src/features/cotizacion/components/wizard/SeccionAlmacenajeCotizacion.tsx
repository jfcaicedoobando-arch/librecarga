import { useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/FormField";
import { WizardSection } from "@/components/shared/WizardSection";
import { useTarifaAlmacenaje } from "../../hooks/wizard/useTarifaAlmacenaje";
import { esCantidadAlmacenajeValida } from "../../domain/buildCostosAlmacenaje";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { formatCurrency } from "@/lib/formatters";

export default function SeccionAlmacenajeCotizacion() {
  const { register, watch, formState: { errors } } = useFormContext<CotizacionFormValues>();
  const tarifaId = watch("almacenajeTarifaId");
  const { data: t } = useTarifaAlmacenaje(tarifaId);
  return <WizardSection title="Almacenaje" columns={2}>
    {!tarifaId && <p role="alert" className="md:col-span-2 text-body-sm text-destructive">
      Elige una tarifa de almacenaje desde la respuesta de Pricing para continuar.
    </p>}
    {t && <div className="md:col-span-2 rounded-md border bg-muted/30 p-3 text-body-sm">
      <strong>{t.proveedor?.nombre ?? "Almacén proveedor"}</strong> · {t.almacenaje_unidad_cobro} · cobro {t.almacenaje_periodicidad?.toLowerCase()} · {formatCurrency(t.flete_base, t.moneda ?? "MXN")}
      {t.minimo != null && <span> · Mínimo {formatCurrency(t.minimo, t.moneda ?? "MXN")}</span>}
    </div>}
    <FormField label="Fecha de ingreso" required error={errors.almacenajeFechaIngreso?.message}>
      <Input type="date" aria-label="Fecha de ingreso al almacén" {...register("almacenajeFechaIngreso", { required: "Captura la fecha de ingreso." })} />
    </FormField>
    <FormField label="Fecha estimada de salida" required error={errors.almacenajeFechaSalida?.message}>
      <Input type="date" aria-label="Fecha estimada de salida del almacén" {...register("almacenajeFechaSalida", { required: "Captura la fecha estimada de salida." })} />
    </FormField>
    <FormField label="Cantidad de unidades" required error={errors.almacenajeCantidad?.message}>
      <Input
        type="number"
        min="0.001"
        step="any"
        aria-label="Cantidad para almacenaje"
        {...register("almacenajeCantidad", {
          valueAsNumber: true,
          validate: (v) =>
            esCantidadAlmacenajeValida(v) || "Captura una cantidad mayor a 0 con hasta 3 decimales.",
        })}
      />
    </FormField>
    <FormField label="Notas para el almacén">
      <Textarea rows={2} aria-label="Notas de almacenaje" {...register("almacenajeNotas")} />
    </FormField>
  </WizardSection>;
}
