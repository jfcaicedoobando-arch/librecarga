/**
 * Sub-componentes `NumerosFields` y `VigenciaFields` de TarifaForm.
 * Extraídos de `TarifaFormFields.tsx` en 13.133.2 para cumplir Power-of-10
 * (≤200 líneas por archivo).
 */
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import type { TarifaInput } from "@/features/costeo/services/tarifas";
import { rangoLabel } from "@/lib/ui/rangoFechasCopy";
import { mensajeVigencia } from "./TarifaForm.helpers";

const invalidCls = (invalid?: boolean) =>
  invalid ? "border-destructive focus-visible:ring-destructive" : undefined;

const noSpinnerCls =
  "[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

interface NumerosProps {
  form: TarifaInput;
  setForm: (f: TarifaInput) => void;
  errores?: Record<string, boolean>;
}

export function NumerosFields({ form, setForm, errores }: NumerosProps) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
      <div>
        <Label htmlFor="tarifa-flete">Flete base USD *</Label>
        <MoneyInput
          id="tarifa-flete"
          value={form.flete_base}
          currency="USD"
          aria-invalid={errores?.flete_base || undefined}
          className={invalidCls(errores?.flete_base) ?? undefined}
          onChange={(n: number) => setForm({ ...form, flete_base: n })}
        />
      </div>
      <div>
        <Label htmlFor="tarifa-dias-libres">Días libres demoras</Label>
        <Input
          id="tarifa-dias-libres"
          type="number" min={0} value={form.dias_libres_demoras === 0 ? "" : form.dias_libres_demoras} placeholder="0"
          className={noSpinnerCls}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setForm({ ...form, dias_libres_demoras: Number(e.target.value) || 0 })}
        />
      </div>
      <div>
        <Label htmlFor="tarifa-transito">Tránsito (días)</Label>
        <Input
          id="tarifa-transito"
          type="number" min={0} value={form.transit_time_dias ?? ""} placeholder="0"
          className={noSpinnerCls}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setForm({ ...form, transit_time_dias: e.target.value ? Number(e.target.value) : null })}
        />
      </div>
    </div>
  );
}

interface VigenciaProps extends NumerosProps {
  disabled?: boolean;
  onDesdeInvalidChange?: (invalid: boolean) => void;
  onHastaInvalidChange?: (invalid: boolean) => void;
}

export function VigenciaFields({
  form, setForm, errores, disabled = false, onDesdeInvalidChange, onHastaInvalidChange,
}: VigenciaProps) {
  const id = useId();
  const errorDesde = errores?.vigente_desde && !form.vigente_desde ? "Captura la fecha de inicio de vigencia." : null;
  const errorHasta = errores?.vigente_hasta
    ? (!form.vigente_hasta ? "Captura la fecha de fin de vigencia." : mensajeVigencia(form.vigente_desde, form.vigente_hasta))
    : null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <Label htmlFor={`${id}-desde`}>{rangoLabel("Vigencia", "desde")} *</Label>
        <DatePickerMx
          id={`${id}-desde`}
          calendarLabel="Elegir inicio de vigencia"
          value={form.vigente_desde}
          calendarMax={form.vigente_hasta || undefined}
          disabled={disabled}
          onInvalidChange={onDesdeInvalidChange}
          onChange={(v) => setForm({ ...form, vigente_desde: v })}
          errorText={errorDesde}
          className="w-full"
        />
      </div>
      <div>
        <Label htmlFor={`${id}-hasta`}>{rangoLabel("Vigencia", "hasta")} *</Label>
        <DatePickerMx
          id={`${id}-hasta`}
          calendarLabel="Elegir término de vigencia"
          value={form.vigente_hasta}
          calendarMin={form.vigente_desde || undefined}
          disabled={disabled}
          onInvalidChange={onHastaInvalidChange}
          onChange={(v) => setForm({ ...form, vigente_hasta: v })}
          errorText={errorHasta}
          className="w-full"
        />
      </div>
    </div>
  );
}
