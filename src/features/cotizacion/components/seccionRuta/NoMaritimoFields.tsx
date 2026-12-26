import { useMemo } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { dateToIso, isoToDate } from "@/components/ui/date-picker-mx-helpers";
import { FormField } from "@/components/shared/FormField";
import { TransitoField } from "./TarifaFields";
import SeguroBlock from "./SeguroBlock";
import type { TarifaCtx } from "./overrideHelpers";
import type { CotizacionFormValues } from "@/features/cotizacion/hooks";
import { FRECUENCIAS_COTIZACION } from "@/features/cotizacion/domain/frecuencias";

interface Props {
  ctx: UseFormReturn<CotizacionFormValues>;
  tarifaCtx: TarifaCtx;
  tarifaHasta: Date | null;
}

export default function NoMaritimoFields({ ctx, tarifaCtx, tarifaHasta }: Props) {
  const { watch, setValue, setError, clearErrors, formState: { errors } } = ctx;
  const seguro = watch("seguro");
  const validezPropuesta = watch("validezPropuesta");

  const hoy = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  return (
    <>
      <TransitoField ctx={ctx} tarifaCtx={tarifaCtx} />

      <FormField label="Frecuencia">
        <Select value={watch("frecuencia") || undefined} onValueChange={v => setValue("frecuencia", v)}>
          <SelectTrigger><SelectValue placeholder="Seleccionar frecuencia" /></SelectTrigger>
          <SelectContent>
            {FRECUENCIAS_COTIZACION.map((f) => (
              <SelectItem key={f} value={f}>{f}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      <FormField label="Ruta" span={2}>
        <Input value={watch("rutaTexto")} onChange={e => setValue("rutaTexto", e.target.value)} placeholder="Ej. Manzanillo → Los Angeles → Nueva York" />
      </FormField>

      <FormField
        label="Validez de la propuesta"
        error={errors.validezPropuesta?.type === "manual" ? undefined : errors.validezPropuesta?.message}
      >
        <DatePickerMx
          value={validezPropuesta ? dateToIso(validezPropuesta) : ""}
          onChange={(iso) => setValue("validezPropuesta", iso ? isoToDate(iso) : undefined, { shouldValidate: true, shouldDirty: true })}
          calendarMin={dateToIso(hoy)}
          calendarMax={tarifaHasta ? dateToIso(tarifaHasta) : undefined}
          min={dateToIso(hoy)}
          max={tarifaHasta ? dateToIso(tarifaHasta) : undefined}
          onInvalidChange={(invalid) => {
            if (invalid) setError("validezPropuesta", { type: "manual", message: "Fecha inválida. Usa DD/MM/AAAA." });
            else clearErrors("validezPropuesta");
          }}
          calendarLabel="Elegir validez de la propuesta"
          className="w-full"
        />
      </FormField>

      <SeguroBlock ctx={ctx} seguro={seguro} />

      {/* BL-COT-04: "Días libres en destino"/"Carta garantía"/"Días de
          almacenaje" y la carga FCL/LCL son datos marítimos. Este bloque sólo
          se renderiza en aéreo/terrestre/multimodal, donde no aplican. */}
    </>
  );
}
