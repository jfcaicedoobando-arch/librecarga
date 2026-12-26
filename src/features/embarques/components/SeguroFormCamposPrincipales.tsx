/**
 * Bloque R — Campos principales del formulario de póliza: aseguradora,
 * número de póliza, vigencia, moneda y prima.
 */
import { Input } from "@/components/ui/input";
import { NumericInput } from "@/components/shared/NumericInput";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { MonedaSeguro, SeguroEmbarqueInput } from "@/features/embarques/services/seguros";

type FormState = Omit<SeguroEmbarqueInput, "embarque_id">;

interface Props {
  form: FormState;
  setField: <K extends keyof FormState>(k: K, v: FormState[K]) => void;
  disabled?: boolean;
  onDesdeInvalidChange?: (invalid: boolean) => void;
  onHastaInvalidChange?: (invalid: boolean) => void;
}

export function SeguroFormCamposPrincipales({
  form, setField, disabled = false, onDesdeInvalidChange, onHastaInvalidChange,
}: Props) {
  return (
    <>
      <div>
        <Label htmlFor="seguro-aseguradora">Aseguradora *</Label>
        <Input id="seguro-aseguradora" name="aseguradora" aria-required value={form.aseguradora} onChange={(e) => setField("aseguradora", e.target.value)} />
      </div>
      <div>
        <Label htmlFor="seguro-poliza">Número de póliza *</Label>
        <Input id="seguro-poliza" name="numeroPoliza" spellCheck={false} aria-required value={form.numero_poliza} onChange={(e) => setField("numero_poliza", e.target.value)} />
      </div>

      <div>
        <Label htmlFor="seguro-vigencia-desde">Vigencia desde *</Label>
        <DatePickerMx
          id="seguro-vigencia-desde"
          aria-required
          value={form.vigencia_desde}
          calendarMax={form.vigencia_hasta || undefined}
          disabled={disabled}
          onInvalidChange={onDesdeInvalidChange}
          onChange={(v) => setField("vigencia_desde", v)}
          className="w-full"
        />
      </div>
      <div>
        <Label htmlFor="seguro-vigencia-hasta">Vigencia hasta *</Label>
        <DatePickerMx
          id="seguro-vigencia-hasta"
          aria-required
          value={form.vigencia_hasta}
          calendarMin={form.vigencia_desde || undefined}
          disabled={disabled}
          onInvalidChange={onHastaInvalidChange}
          onChange={(v) => setField("vigencia_hasta", v)}
          errorText={
            form.vigencia_desde && form.vigencia_hasta && form.vigencia_hasta < form.vigencia_desde
              ? "La vigencia final es anterior a la inicial."
              : null
          }
          className="w-full"
        />
      </div>

      <div>
        <Label htmlFor="seguro-moneda">Moneda</Label>
        <Select value={form.moneda} onValueChange={(v) => setField("moneda", v as MonedaSeguro)}>
          <SelectTrigger id="seguro-moneda"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="MXN">MXN</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
            <SelectItem value="EUR">EUR</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div>
        <Label htmlFor="seguro-prima">Prima (costo) *</Label>
        <NumericInput id="seguro-prima" name="prima" decimals maxDecimals={2} aria-required value={form.prima}
          aria-invalid={form.prima < 0 || undefined}
          aria-describedby={form.prima < 0 ? "seguro-prima-error" : undefined}
          onChange={(n) => setField("prima", n)} className="h-10" />
        {form.prima < 0 && (
          <p id="seguro-prima-error" className="text-body-sm text-destructive mt-1">La prima no puede ser negativa.</p>
        )}
      </div>
    </>
  );
}
