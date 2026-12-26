import { useCallback } from "react";
import { Controller, useFormContext } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/FormField";
import { WizardSection } from "@/components/shared/WizardSection";
import { useTarifaAlmacenaje } from "../../hooks/wizard/useTarifaAlmacenaje";
import { esCantidadAlmacenajeValida } from "../../domain/buildCostosAlmacenaje";
import type { CotizacionFormValues } from "@/features/cotizacion/types";
import { formatCurrency } from "@/lib/formatters";

export default function SeccionAlmacenajeCotizacion() {
  const { control, register, watch, setError, clearErrors, formState: { errors } } = useFormContext<CotizacionFormValues>();
  const tarifaId = watch("almacenajeTarifaId");
  const fechaIngreso = watch("almacenajeFechaIngreso");
  const fechaSalida = watch("almacenajeFechaSalida");
  const { data: t } = useTarifaAlmacenaje(tarifaId);
  const marcarFecha = useCallback((campo: "almacenajeFechaIngreso" | "almacenajeFechaSalida", invalid: boolean) => {
    if (invalid) setError(campo, { type: "manual", message: "Fecha inválida. Usa DD/MM/AAAA." });
    else clearErrors(campo);
  }, [setError, clearErrors]);
  return <WizardSection title="Almacenaje" columns={2}>
    {!tarifaId && <p role="alert" className="md:col-span-2 text-body-sm text-destructive">
      Elige una tarifa de almacenaje desde la respuesta de Pricing para continuar.
    </p>}
    {t && <div className="md:col-span-2 rounded-md border bg-muted/30 p-3 text-body-sm">
      <strong>{t.proveedor?.nombre ?? "Almacén proveedor"}</strong> · {t.almacenaje_unidad_cobro} · cobro {t.almacenaje_periodicidad?.toLowerCase()} · {formatCurrency(t.flete_base, t.moneda ?? "MXN")}
      {t.minimo != null && <span> · Mínimo {formatCurrency(t.minimo, t.moneda ?? "MXN")}</span>}
    </div>}
    <FormField label="Fecha de ingreso" htmlFor="almacenaje-fecha-ingreso" required error={errors.almacenajeFechaIngreso?.message}>
      <Controller
        control={control}
        name="almacenajeFechaIngreso"
        rules={{ required: "Captura la fecha de ingreso." }}
        render={({ field }) => (
          <DatePickerMx
            id="almacenaje-fecha-ingreso"
            value={field.value ?? ""}
            onChange={field.onChange}
            onInvalidChange={(invalid) => marcarFecha("almacenajeFechaIngreso", invalid)}
            calendarMax={fechaSalida || undefined}
            aria-label="Fecha de ingreso al almacén"
            calendarLabel="Elegir fecha de ingreso al almacén"
            className="w-full"
          />
        )}
      />
    </FormField>
    <FormField label="Fecha estimada de salida" htmlFor="almacenaje-fecha-salida" required error={errors.almacenajeFechaSalida?.message}>
      <Controller
        control={control}
        name="almacenajeFechaSalida"
        rules={{ required: "Captura la fecha estimada de salida." }}
        render={({ field }) => (
          <DatePickerMx
            id="almacenaje-fecha-salida"
            value={field.value ?? ""}
            onChange={field.onChange}
            onInvalidChange={(invalid) => marcarFecha("almacenajeFechaSalida", invalid)}
            calendarMin={fechaIngreso || undefined}
            aria-label="Fecha estimada de salida del almacén"
            calendarLabel="Elegir fecha estimada de salida del almacén"
            className="w-full"
          />
        )}
      />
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
