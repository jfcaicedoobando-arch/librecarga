import { Calendar as CalendarIcon } from "lucide-react";
import { es } from "react-day-picker/locale/es";
import { Calendar } from "@/components/ui/calendar";
import { PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { esDiaInhabilMx } from "@/lib/date/festivosMx";
import { pickerIconClass } from "@/components/ui/picker-mx-shell";
import { dateToIso, isoToDate, isoToDisplay } from "./date-picker-mx-helpers";
import { Hint } from "@/components/ui/hint";

interface TriggerProps {
  ariaLabel?: string;
  disabled?: boolean;
  suppressed?: boolean;
}

/** Botón disparador del calendario embebido en `DatePickerMx`. */
export function DatePickerMxCalendarTrigger({
  ariaLabel = "Abrir calendario",
  disabled,
  suppressed = false,
}: TriggerProps) {
  return (
    /* Hint va POR FUERA de PopoverTrigger: `asChild` clona props (onClick, ref)
       en su hijo directo, y `Hint` no las reenvía. */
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
          aria-label={ariaLabel}
          className="inline-flex w-9 h-11 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:hover:bg-transparent md:size-auto md:p-0.5"
        >
          <CalendarIcon className={pickerIconClass} aria-hidden="true" />
        </button>
      </PopoverTrigger>
    </Hint>
  );
}

interface ContentProps {
  value: string;
  min?: string;
  max?: string;
  /** Resalta (sin deshabilitar) fines de semana y festivos oficiales. */
  marcarInhabiles?: boolean;
  onPick: (iso: string) => void;
  onClear: () => void;
  /** Se invoca al cerrar por selección o Escape para devolver foco al input. */
  onCerrar?: () => void;
  /** Garantiza el retorno de foco al input al cerrarse el popover. */
  onCloseAutoFocus?: (event: Event) => void;
}

/** Contenido del popover con Calendar embebido, extraído para respetar Power-of-10. */
export function DatePickerMxCalendarContent({
  value, min, max, marcarInhabiles, onPick, onClear, onCerrar, onCloseAutoFocus,
}: ContentProps) {
  const selectedDate = isoToDate(value);
  const minDate = min ? isoToDate(min) : undefined;
  const maxDate = max ? isoToDate(max) : undefined;
  const dayDisabled: Array<{ before: Date } | { after: Date }> = [];
  if (minDate) dayDisabled.push({ before: minDate });
  if (maxDate) dayDisabled.push({ after: maxDate });

  return (
    <PopoverContent
      className="w-auto p-0 max-h-[var(--radix-popover-content-available-height)] overflow-y-auto"
      align="start"
      onEscapeKeyDown={() => onCerrar?.()}
      onCloseAutoFocus={onCloseAutoFocus}
    >
      <Calendar
        mode="single"
        selected={selectedDate}
        defaultMonth={selectedDate ?? maxDate ?? minDate}
        disabled={dayDisabled.length ? dayDisabled : undefined}
        modifiers={marcarInhabiles ? { inhabil: (d: Date) => esDiaInhabilMx(dateToIso(d)) } : undefined}
        modifiersClassNames={marcarInhabiles ? { inhabil: "text-warning" } : undefined}
        onSelect={(d) => {
          if (!d) onClear();
          else onPick(dateToIso(d));
          onCerrar?.();
        }}
        autoFocus
        locale={es}
        captionLayout="dropdown"
        startMonth={new Date(1900, 0)}
        endMonth={new Date(2100, 11)}
        className={cn("p-3 pointer-events-auto")}
      />
    </PopoverContent>
  );
}

export { isoToDisplay };
