import { useId } from "react";
import { Button } from "@/components/ui/button";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { hoyMx } from "@/lib/date/hoyMx";
import { MAX_PAGINAS_PDF, type LecturaPdf } from "../domain/estadoPdf";

const SIN_ELEGIR = "__none__";

const campos = [
  ["opening", "Saldo inicial"], ["closing", "Saldo final"],
  ["credits", "Total de abonos"], ["debits", "Total de cargos"],
  ["creditCount", "Número de abonos"], ["debitCount", "Número de cargos"],
] as const;

type Cambiar = (cambios: Partial<LecturaPdf>) => void;

function paginasEsperadas(paginas: number | null) {
  return paginas && Number.isInteger(paginas) && paginas > 0 && paginas <= MAX_PAGINAS_PDF
    ? Array.from({ length: paginas }, (_, i) => i + 1) : [];
}

function FechaEstadoField({ id, label, value, disabled, max, calendarMin, calendarMax, onInvalidChange, onChange }: {
  id: string; label: string; value: string | null; disabled?: boolean;
  max: string; calendarMin?: string; calendarMax: string;
  onInvalidChange: (inv: boolean) => void; onChange: (v: string | null) => void;
}) {
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>{label}</Label>
      <DatePickerMx id={id} aria-label={label} value={value ?? ""} disabled={disabled}
        max={max} calendarMin={calendarMin} calendarMax={calendarMax}
        onInvalidChange={onInvalidChange} onChange={(v) => onChange(v || null)} />
    </div>
  );
}

export function ResumenEstadoPdf({
  datos, cambiar, paginasFijas, disabled, onFechaInvalida,
}: {
  datos: LecturaPdf;
  cambiar: Cambiar;
  paginasFijas: boolean;
  disabled?: boolean;
  onFechaInvalida: (campo: "from" | "to", invalida: boolean) => void;
}) {
  const bankId = useId();
  const last4Id = useId();
  const currencyId = useId();
  const fromId = useId();
  const toId = useId();
  const pagesId = useId();
  const faltantes = paginasEsperadas(datos.pages);
  const revisadas = new Set(datos.readPages);
  const pendientes = faltantes.filter((n) => !revisadas.has(n));
  const hoy = hoyMx();
  return (
    <div className="space-y-3">
      <p className="text-body-sm text-muted-foreground">
        Compara el resumen con el detalle de todas las páginas. Si el banco omite los conteos, cuenta los movimientos del PDF por separado. Si no hay movimientos, registra ceros en los totales y conteos.
      </p>
      {datos.bank === "BBVA" && (
        <p className="text-body-sm">
          La portada puede venir sin texto. Revisa también los movimientos en la página del resumen y sus
          referencias en la siguiente. Usa la columna de cargos o abonos para el signo, incluso si el texto dice «Pago».
        </p>
      )}
      {datos.bank === "BASE" && (
        <p className="text-body-sm">
          En Banco BASE suma depósitos e intereses pagados como abonos. Verifica que la comisión cobrada menos el descuento sea igual a la comisión efectiva. Suma retiros, comisión efectiva e IVA como cargos. Omite el desglose repetido y registra solo los movimientos impresos.
        </p>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-1">
          <Label htmlFor={bankId}>Banco</Label>
          <Select
            value={datos.bank ?? SIN_ELEGIR}
            onValueChange={(v) => cambiar({ bank: v === "BASE" ? "BASE" : v === "BBVA" ? "BBVA" : null })}
          >
            <SelectTrigger id={bankId}><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SIN_ELEGIR}>Selecciona</SelectItem>
              <SelectItem value="BBVA">BBVA</SelectItem>
              <SelectItem value="BASE">Banco BASE</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={last4Id}>Últimos 4 dígitos</Label>
          <Input id={last4Id} aria-label="Últimos 4 dígitos" type="text" inputMode="numeric" maxLength={4}
            className="font-mono tabular-nums" value={datos.accountLast4 ?? ""} onChange={(e) => cambiar({ accountLast4: e.target.value || null })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor={currencyId}>Moneda</Label>
          <Select
            value={datos.currency ?? SIN_ELEGIR}
            onValueChange={(v) => cambiar({ currency: v === "MXN" ? "MXN" : v === "USD" ? "USD" : null })}
          >
            <SelectTrigger id={currencyId}><SelectValue placeholder="Selecciona" /></SelectTrigger>
            <SelectContent>
              <SelectItem value={SIN_ELEGIR}>Selecciona</SelectItem>
              <SelectItem value="MXN">MXN</SelectItem>
              <SelectItem value="USD">USD</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <FechaEstadoField id={fromId} label="Inicio del estado" value={datos.from} disabled={disabled}
          max={hoy} calendarMax={datos.to ?? hoy}
          onInvalidChange={(inv) => onFechaInvalida("from", inv)} onChange={(from) => cambiar({ from })} />
        <FechaEstadoField id={toId} label="Fin del estado" value={datos.to} disabled={disabled}
          max={hoy} calendarMin={datos.from ?? undefined} calendarMax={hoy}
          onInvalidChange={(inv) => onFechaInvalida("to", inv)} onChange={(to) => cambiar({ to })} />
        <div className="space-y-1">
          <Label htmlFor={pagesId}>Páginas del PDF</Label>
          <Input id={pagesId} aria-label="Páginas del PDF" type="number" min={1} max={MAX_PAGINAS_PDF}
            className="tabular-nums" value={datos.pages ?? ""} readOnly={paginasFijas}
            onChange={(e) => cambiar({ pages: e.target.valueAsNumber || null, readPages: [] })} />
        </div>
        {campos.map(([campo, nombre]) => (
          <div key={campo} className="space-y-1">
            <Label htmlFor={`${pagesId}-${campo}`}>{nombre}</Label>
            <Input id={`${pagesId}-${campo}`} aria-label={nombre} type="number" step={campo.endsWith("Count") ? 1 : "0.01"}
              className="tabular-nums" value={datos[campo] ?? ""}
              onChange={(e) => cambiar({ [campo]: e.target.value === "" ? null : e.target.valueAsNumber })} />
          </div>
        ))}
      </div>
      <p className="text-body-sm tabular-nums">Páginas revisadas · {revisadas.size} de {datos.pages ?? "?"}</p>
      {!!faltantes.length && (pendientes.length > 0 || datos.readPages.length !== faltantes.length) && (
        <div className="space-y-1">
          {!!pendientes.length && (
            <p className="text-body-sm tabular-nums">
              Páginas por revisar · {pendientes.slice(0, 20).join(", ")}{pendientes.length > 20 && "…"}
            </p>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => cambiar({ readPages: faltantes })}>
            Ya cotejé todas las páginas con el PDF
          </Button>
        </div>
      )}
    </div>
  );
}
