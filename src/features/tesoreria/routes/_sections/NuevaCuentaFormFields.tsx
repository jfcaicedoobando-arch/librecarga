/**
 * Campos del formulario de alta de cuenta bancaria.
 * Extraído de `TesoreriaCuentas` (límite Power-of-10 de 200 líneas).
 */
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/shared/MoneyInput";

import { Label } from "@/components/ui/label";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { useTesoreriaCuentasController, Moneda } from "@/features/tesoreria/hooks/useTesoreriaCuentasController";
import { validarDatosBancarios } from "@/lib/domain/datosBancarios";
import { hoyMx } from "@/lib/date/hoyMx";

type Controller = ReturnType<typeof useTesoreriaCuentasController>;

export interface NuevaCuentaFormFieldsProps {
  form: Controller["form"];
  setField: Controller["setField"];
  /** En edición, si la cuenta ya tiene movimientos no se permite cambiar moneda. */
  monedaBloqueada?: boolean;
  /** Notifica cuando la fecha de corte es inválida o futura. */
  onFechaInvalida?: (invalid: boolean) => void;
}

export function NuevaCuentaFormFields({ form, setField, monedaBloqueada = false, onFechaInvalida }: NuevaCuentaFormFieldsProps) {
  const hoy = hoyMx();
  // Ola 11 · RFE-07: aviso inline con la misma regla/mensajes que proveedores.
  const errorClabe = form.clabe
    ? validarDatosBancarios({ esExtranjero: false, clabe: form.clabe, swiftBic: null })?.mensaje ?? null
    : null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <Label htmlFor="cuenta-banco">Banco</Label>
        <Input id="cuenta-banco" name="banco" value={form.banco} onChange={(e) => setField("banco", e.target.value)} />
      </div>
      <div>
        <Label htmlFor="cuenta-alias">Alias *</Label>
        <Input id="cuenta-alias" name="alias" value={form.alias} onChange={(e) => setField("alias", e.target.value)} placeholder="BBVA Cheques MXN" />
      </div>
      <div>
        <Label htmlFor="cuenta-numero">Número de cuenta</Label>
        <Input id="cuenta-numero" name="numero" inputMode="numeric" spellCheck={false} value={form.numero} onChange={(e) => setField("numero", e.target.value)} />
      </div>
      <div>
        <Label htmlFor="cuenta-clabe">CLABE</Label>
        <Input
          id="cuenta-clabe"
          name="clabe"
          spellCheck={false}
          value={form.clabe}
          onChange={(e) => setField("clabe", e.target.value.replace(/\D/g, "").slice(0, 18))}
          inputMode="numeric"
          maxLength={18}
          placeholder="18 dígitos"
          aria-invalid={Boolean(errorClabe) || undefined}
          aria-describedby={errorClabe ? "cuenta-clabe-error" : undefined}
        />
        {errorClabe && (
          <p id="cuenta-clabe-error" className="text-body-sm text-destructive pt-1" role="alert">{errorClabe}</p>
        )}
      </div>
      <div>
        <Label htmlFor="cuenta-moneda">Moneda</Label>
        <Select value={form.moneda} onValueChange={(v) => setField("moneda", v as Moneda)} disabled={monedaBloqueada}>
          <SelectTrigger id="cuenta-moneda"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="MXN">MXN</SelectItem>
            <SelectItem value="USD">USD</SelectItem>
            <SelectItem value="EUR">EUR</SelectItem>
          </SelectContent>
        </Select>
        {monedaBloqueada && (
          <p className="text-body-sm text-muted-foreground pt-1">
            La cuenta ya tiene movimientos: la moneda no se puede cambiar.
          </p>
        )}
      </div>
      <div>
        <Label htmlFor="cuenta-saldo-inicial">Saldo inicial</Label>
        <MoneyInput
          id="cuenta-saldo-inicial"
          value={form.saldoInicial}
          onChange={(n) => setField("saldoInicial", n)}
          currency={form.moneda}
          allowNegative
        />
      </div>

      <div>
        <Label htmlFor="cuenta-saldo-fecha">Saldo inicial al día *</Label>
        <DatePickerMx
          id="cuenta-saldo-fecha"
          aria-describedby="cuenta-saldo-corte"
          value={form.fechaSaldoInicial}
          onChange={(v) => setField("fechaSaldoInicial", v)}
          max={hoy}
          calendarMax={hoy}
          allowClear={false}
          onInvalidChange={onFechaInvalida}
          className="w-full"
        />
      </div>
      <p id="cuenta-saldo-corte" className="sm:col-span-2 text-body-sm text-muted-foreground">
        Los movimientos con fecha anterior a este día se guardan como historial, pero no
        afectan el saldo: ya vienen incluidos en el saldo inicial.
      </p>
    </div>
  );
}
