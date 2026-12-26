import { Calendar as CalendarIcon } from "lucide-react";
import { es } from "react-day-picker/locale/es";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Hint } from "@/components/ui/hint";
import { Input } from "@/components/ui/input";
import { PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { pickerIconClass } from "@/components/ui/picker-mx-shell";
import { cn } from "@/lib/utils";
import { esDiaInhabilMx } from "@/lib/date/festivosMx";
import { dateToIso, isoToDate } from "./date-picker-mx-helpers";

/** Botón disparador del calendario embebido en `DateTimePickerMx`. */
export function DateTimePickerMxTrigger({
  disabled,
  suppressed = false,
}: {
  disabled: boolean;
  suppressed?: boolean;
}) {
  return (
    <Hint
      label="Abrir calendario (Alt + Flecha abajo)"
      suppressed={suppressed}
      className="max-w-[min(24rem,calc(100vw-2rem))] whitespace-normal [overflow-wrap:anywhere]"
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label="Abrir calendario"
          className="inline-flex w-9 h-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:hover:bg-transparent md:size-auto md:p-0.5"
        >
          <CalendarIcon className={pickerIconClass} aria-hidden="true" />
        </button>
      </PopoverTrigger>
    </Hint>
  );
}

interface Props {
  horaId: string;
  iso: string;
  hora: string;
  min?: string;
  max?: string;
  avisarInhabil: boolean;
  onSelectDate: (iso: string) => void;
  onChangeHora: (hora: string) => void;
  onDone: () => void;
  onCloseAutoFocus?: (event: Event) => void;
  rangeError?: string | null;
}

/** Contenido del popover de `DateTimePickerMx` (extraído por Power of 10). */
export function DateTimePickerMxPopoverContent({
  horaId, iso, hora, min, max, avisarInhabil, onSelectDate, onChangeHora, onDone, onCloseAutoFocus, rangeError,
}: Props) {
  const minDate = min ? isoToDate(min) : undefined;
  const maxDate = max ? isoToDate(max) : undefined;
  const horaMin = min && iso && min.slice(0, 10) === iso && min.length >= 16 ? min.slice(11, 16) : undefined;
  const horaMax = max && iso && max.slice(0, 10) === iso && max.length >= 16 ? max.slice(11, 16) : undefined;
  const dayDisabled: Array<{ before: Date } | { after: Date }> = [];
  if (minDate) dayDisabled.push({ before: minDate });
  if (maxDate) dayDisabled.push({ after: maxDate });

  return (
    <PopoverContent
      className="flex max-h-[var(--radix-popover-content-available-height)] w-auto flex-col overflow-hidden p-0 pointer-events-auto"
      align="start"
      onEscapeKeyDown={() => onDone()}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <Calendar
          mode="single"
          selected={isoToDate(iso)}
          defaultMonth={isoToDate(iso) ?? maxDate ?? minDate}
          disabled={dayDisabled.length ? dayDisabled : undefined}
          // No borrar la fecha al volver a hacer clic en el día ya seleccionado.
          onSelect={(d) => {
            if (d) onSelectDate(dateToIso(d));
          }}
          modifiers={avisarInhabil ? { inhabil: (d: Date) => esDiaInhabilMx(dateToIso(d)) } : undefined}
          modifiersClassNames={avisarInhabil ? { inhabil: "text-warning" } : undefined}
          autoFocus
          locale={es}
          captionLayout="dropdown"
          startMonth={new Date(1900, 0)}
          endMonth={new Date(2100, 11)}
          className={cn("p-3 pointer-events-auto")}
        />
      </div>
      <div className="shrink-0 border-t p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label htmlFor={horaId} className="text-body-sm text-muted-foreground">Hora</label>
            <Input
              id={horaId}
              type="time"
              min={horaMin}
              max={horaMax}
              value={hora}
              onChange={(e) => onChangeHora(e.target.value)}
              className="h-11 md:h-9 w-36"
            />
          </div>
          <Button type="button" size="sm" variant="secondary" onClick={onDone}>
            Listo
          </Button>
        </div>
        {rangeError && (
          <p role="alert" className="text-body-sm text-destructive">{rangeError}</p>
        )}
      </div>
    </PopoverContent>
  );
}
