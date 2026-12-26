/**
 * DiagnosticoFilters — Controles de filtrado para `/admin/diagnostico`.
 * Sin lógica de datos: sólo recibe valores y callbacks.
 */
import { useState } from "react";
import SearchInput from "@/components/shared/SearchInput";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { FormField } from "@/components/shared/FormField";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { RotateCcw } from "lucide-react";
import type { AppLogLevel } from "@/features/admin/hooks";
import { RANGO_DESDE_LABEL, RANGO_HASTA_LABEL } from "@/lib/ui/rangoFechasCopy";

interface Props {
  level: AppLogLevel | "todos";
  onLevelChange: (v: AppLogLevel | "todos") => void;
  fn: string | "todos";
  onFnChange: (v: string) => void;
  fnOptions: string[];
  search: string;
  onSearchChange: (v: string) => void;
  from: string | null;
  to: string | null;
  onFromChange: (v: string | null) => void;
  onToChange: (v: string | null) => void;
  onReset: () => void;
}

export function DiagnosticoFilters({
  level,
  onLevelChange,
  fn,
  onFnChange,
  fnOptions,
  search,
  onSearchChange,
  from,
  to,
  onFromChange,
  onToChange,
  onReset,
}: Props) {
  const [inv, setInv] = useState({ d: false, h: false });
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-md border bg-card p-4 md:grid-cols-3">
      <FormField label="Buscar en mensaje" htmlFor="diag-search">
        <SearchInput
          value={search}
          onChange={onSearchChange}
          placeholder="texto contenido en msg…"
        />
      </FormField>
      <FormField label="Nivel" htmlFor="diag-level">
        <Select value={level} onValueChange={(v) => onLevelChange(v as AppLogLevel | "todos")}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todos</SelectItem>
            <SelectItem value="info">Info</SelectItem>
            <SelectItem value="warn">Warning</SelectItem>
            <SelectItem value="error">Error</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField label="Función" htmlFor="diag-function">
        <Select value={fn} onValueChange={onFnChange}>
          <SelectTrigger><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="todos">Todas</SelectItem>
            {fnOptions.map((f) => (
              <SelectItem key={f} value={f}>{f}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={RANGO_DESDE_LABEL} htmlFor="diag-from">
        <DatePickerMx
          calendarLabel="Abrir calendario de fecha inicial"
          max={to || undefined}
          calendarMax={to || undefined}
          value={from ?? ""}
          onInvalidChange={(d) => setInv((p) => ({ ...p, d }))}
          aria-invalid={inv.d || undefined}
          onChange={(v) => onFromChange(v || null)}
          className="w-full"
        />
      </FormField>
      <FormField label={RANGO_HASTA_LABEL} htmlFor="diag-to">
        <DatePickerMx
          calendarLabel="Abrir calendario de fecha final"
          min={from || undefined}
          calendarMin={from || undefined}
          value={to ?? ""}
          onInvalidChange={(h) => setInv((p) => ({ ...p, h }))}
          aria-invalid={inv.h || undefined}
          onChange={(v) => onToChange(v || null)}
          className="w-full"
        />
      </FormField>
      <div className="sm:col-span-2 md:col-span-3 flex justify-end">
        <Button variant="ghost" size="sm" onClick={onReset}>
          <RotateCcw className="h-3.5 w-3.5 mr-1" /> Limpiar filtros
        </Button>
      </div>
    </div>
  );
}
