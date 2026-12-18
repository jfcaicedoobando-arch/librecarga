import { useQuery } from "@tanstack/react-query";
import { useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/FormField";
import { WizardSection } from "@/components/shared/WizardSection";
import { supabase } from "@/integrations/supabase/client";
import { cotizaciones } from "@/features/cotizacion/queryKeys";
import type { CotizacionFormValues } from "@/features/cotizacion/types";

export default function SeccionAlmacenajeCotizacion() {
  const { register, watch, formState: { errors } } = useFormContext<CotizacionFormValues>();
  const tarifaId = watch("almacenajeTarifaId");
  const tarifa = useQuery({
    queryKey: cotizaciones.tarifaAlmacenaje(tarifaId), enabled: Boolean(tarifaId),
    queryFn: async () => {
      const { data, error } = await supabase.from("costeo_tarifas")
        .select("flete_base, moneda, minimo, almacenaje_unidad_cobro, almacenaje_periodicidad, proveedor:proveedores(nombre)")
        .eq("id", tarifaId!).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const t = tarifa.data;
  return <WizardSection title="Almacenaje" columns={2}>
    {!tarifaId && <p role="alert" className="md:col-span-2 text-body-sm text-destructive">
      Elige una tarifa de almacenaje desde la respuesta de Pricing para continuar.
    </p>}
    {t && <div className="md:col-span-2 rounded-md border bg-muted/30 p-3 text-body-sm">
      <strong>{t.proveedor?.nombre ?? "Almacén proveedor"}</strong> · {t.almacenaje_unidad_cobro} · cobro {t.almacenaje_periodicidad?.toLowerCase()} · {t.moneda} {t.flete_base.toLocaleString("es-MX", { minimumFractionDigits: 2 })}
      {t.minimo != null && <span> · Mínimo {t.moneda} {t.minimo.toLocaleString("es-MX", { minimumFractionDigits: 2 })}</span>}
    </div>}
    <FormField label="Fecha de ingreso" required error={errors.almacenajeFechaIngreso?.message}>
      <Input type="date" aria-label="Fecha de ingreso al almacén" {...register("almacenajeFechaIngreso", { required: "Captura la fecha de ingreso." })} />
    </FormField>
    <FormField label="Fecha estimada de salida" required error={errors.almacenajeFechaSalida?.message}>
      <Input type="date" aria-label="Fecha estimada de salida del almacén" {...register("almacenajeFechaSalida", { required: "Captura la fecha estimada de salida." })} />
    </FormField>
    <FormField label="Cantidad de unidades" required error={errors.almacenajeCantidad?.message}>
      <Input type="number" min="1" step="1" aria-label="Cantidad para almacenaje" {...register("almacenajeCantidad", { valueAsNumber: true, min: { value: 1, message: "Captura al menos una unidad." } })} />
    </FormField>
    <FormField label="Notas para el almacén">
      <Textarea rows={2} aria-label="Notas de almacenaje" {...register("almacenajeNotas")} />
    </FormField>
  </WizardSection>;
}
