import { useState } from "react";
import { format } from "date-fns/format";
import { startOfMonth } from "date-fns/startOfMonth";
import { endOfMonth } from "date-fns/endOfMonth";
import { isSameDay } from "date-fns/isSameDay";
import { es } from "date-fns/locale/es";
import { FormField } from "@/components/shared/FormField";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { formatDateOnlyLocal, parseDateOnlyLocal } from "@/lib/date/dateOnly";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { MobileFiltersSheet } from "@/components/shared/MobileFiltersSheet";
import { defaultReportesFilters, type ReportesFilters } from "../domain/reportesFilters";
import { cn } from "@/lib/utils";
import { RANGO_DESDE_LABEL, RANGO_HASTA_LABEL } from "@/lib/ui/rangoFechasCopy";

const MODOS = [
  { value: "all", label: "Todos los modos" },
  { value: "Marítimo", label: "Marítimo" },
  { value: "Aéreo", label: "Aéreo" },
  { value: "Terrestre", label: "Terrestre" },
  { value: "Multimodal", label: "Multimodal" },
];

interface Props {
  fechaDesde: Date;
  fechaHasta: Date;
  modo: string;
  onFechaDesdeChange: (d: Date) => void;
  onFechaHastaChange: (d: Date) => void;
  onModoChange: (m: string) => void;
  onApplyFilters: (filters: ReportesFilters) => void;
}

function DateField({ id, label, value, onChange, calendarMin, calendarMax, onInvalidChange, fullWidth }: {
  id: string;
  label: string;
  value: Date;
  onChange: (d: Date) => void;
  calendarMin?: string;
  calendarMax?: string;
  onInvalidChange?: (invalid: boolean) => void;
  fullWidth?: boolean;
}) {
  return (
    <FormField label={label} htmlFor={id} className={fullWidth ? "w-full" : undefined}>
      <DatePickerMx id={id} value={formatDateOnlyLocal(value)}
        onChange={(iso) => { if (iso) onChange(parseDateOnlyLocal(iso)); }}
        calendarMin={calendarMin}
        calendarMax={calendarMax}
        onInvalidChange={onInvalidChange}
        calendarLabel={label === RANGO_DESDE_LABEL ? "Abrir calendario de inicio" : "Abrir calendario de fin"}
        aria-required allowClear={false} />
    </FormField>
  );
}

function ModoField({ id, value, onChange, fullWidth }: { id: string; value: string; onChange: (m: string) => void; fullWidth?: boolean }) {
  return (
    <FormField label="Modo" htmlFor={id}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className={cn(fullWidth ? "w-full" : "w-[180px]")}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {MODOS.map((m) => (
            <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

export default function ReportesFiltros({ fechaDesde, fechaHasta, modo, onFechaDesdeChange, onFechaHastaChange, onModoChange, onApplyFilters }: Props) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<ReportesFilters>({ fechaDesde, fechaHasta, modo });
  const [draftInvalido, setDraftInvalido] = useState<{ desde: boolean; hasta: boolean }>({ desde: false, hasta: false });
  const handleOpenChange = (next: boolean) => {
    if (next) {
      setDraft({ fechaDesde, fechaHasta, modo });
      setDraftInvalido({ desde: false, hasta: false });
    }
    setOpen(next);
  };
  const hoy = new Date();
  const rangoPersonalizado = !isSameDay(fechaDesde, startOfMonth(hoy)) || !isSameDay(fechaHasta, endOfMonth(hoy));
  const activeCount = Number(modo !== "all") + Number(rangoPersonalizado);

  return (
    <>
      {/* Mobile */}
      <div className="md:hidden">
        <MobileFiltersSheet
          open={open}
          onOpenChange={handleOpenChange}
          title="Filtros de reporte"
          activeCount={open ? Number(draft.modo !== "all") + Number(!isSameDay(draft.fechaDesde, startOfMonth(hoy)) || !isSameDay(draft.fechaHasta, endOfMonth(hoy))) : activeCount}
          onClearAll={() => {
            setDraft(defaultReportesFilters());
            setDraftInvalido({ desde: false, hasta: false });
          }}
          onApply={() => {
            if (draftInvalido.desde || draftInvalido.hasta) return;
            onApplyFilters(draft);
          }}
          triggerLabel="Filtros de fecha y modo"
        >
          <DateField id="reportes-mobile-desde" label={RANGO_DESDE_LABEL} value={draft.fechaDesde} calendarMax={formatDateOnlyLocal(draft.fechaHasta)} onInvalidChange={(inv) => setDraftInvalido((prev) => ({ ...prev, desde: inv }))} onChange={(date) => setDraft((prev) => ({ ...prev, fechaDesde: date, fechaHasta: date > prev.fechaHasta ? endOfMonth(date) : prev.fechaHasta }))} fullWidth />
          <DateField id="reportes-mobile-hasta" label={RANGO_HASTA_LABEL} value={draft.fechaHasta} calendarMin={formatDateOnlyLocal(draft.fechaDesde)} onInvalidChange={(inv) => setDraftInvalido((prev) => ({ ...prev, hasta: inv }))} onChange={(date) => setDraft((prev) => ({ ...prev, fechaHasta: date, fechaDesde: date < prev.fechaDesde ? startOfMonth(date) : prev.fechaDesde }))} fullWidth />
          <ModoField id="reportes-mobile-modo" value={draft.modo} onChange={(value) => setDraft((prev) => ({ ...prev, modo: value }))} fullWidth />
        </MobileFiltersSheet>
        <p className="mt-2 text-body-sm text-muted-foreground" aria-live="polite">
          {format(fechaDesde, "dd MMM yyyy", { locale: es })} → {format(fechaHasta, "dd MMM yyyy", { locale: es })}
          {" · "}{MODOS.find((m) => m.value === modo)?.label ?? modo}
        </p>
      </div>
      {/* Desktop */}
      <div className="hidden md:flex md:flex-wrap md:gap-3 md:items-end">
        <DateField id="reportes-desde" label={RANGO_DESDE_LABEL} value={fechaDesde} calendarMax={formatDateOnlyLocal(fechaHasta)} onChange={onFechaDesdeChange} />
        <DateField id="reportes-hasta" label={RANGO_HASTA_LABEL} value={fechaHasta} calendarMin={formatDateOnlyLocal(fechaDesde)} onChange={onFechaHastaChange} />
        <ModoField id="reportes-modo" value={modo} onChange={onModoChange} />
      </div>
    </>
  );
}
