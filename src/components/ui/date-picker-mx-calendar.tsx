import { Calendar as CalendarIcon } from "lucide-react";
import { es } from "react-day-picker/locale/es";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover, PopoverContent, PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { esDiaInhabilMx } from "@/lib/date/festivosMx";
import { pickerIconClass } from "@/components/ui/picker-mx-shell";
import { dateToIso, isoToDate, isoToDisplay } from "./date-picker-mx-helpers";
import { Hint } from "@/components/ui/hint";

interface Props {
  value: string;
  ariaLabel?: string;
  min?: string;
  max?: string;
  open: boolean;
  disabled?: boolean;
  /** Resalta (sin deshabilitar) fines de semana y festivos oficiales. */
  marcarInhabiles?: boolean;
  setOpen: (o: boolean) => void;
  onPick: (iso: string) => void;
  onClear: () => void;
  /** Se invoca al cerrar el popover para devolver el foco al input. */
  onCerrar?: () => void;
}


/** Botón + popover con Calendar embebido, extraído para respetar el
 *  límite Power-of-10 (≤200 líneas por archivo). */
export function DatePickerMxCalendar({
  value, min, max, open, disabled, marcarInhabiles, setOpen, onPick, onClear, onCerrar, ariaLabel = "Abrir calendario",
}: Props) {
  const selectedDate = isoToDate(value);
  const minDate = min ? isoToDate(min) : undefined;
  const maxDate = max ? isoToDate(max) : undefined;
  const dayDisabled: Array<{ before: Date } | { after: Date }> = [];
  if (minDate) dayDisabled.push({ before: minDate });
  if (maxDate) dayDisabled.push({ after: maxDate });


  const cerrar = () => {
    setOpen(false);
    onCerrar?.();
  };



  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        if (disabled) return;
        setOpen(o);
        if (!o) onCerrar?.();
      }}
    >
      {/* Hint va POR FUERA de PopoverTrigger: `asChild` clona props (onClick, ref)
          en su hijo directo, y `Hint` no las reenvía, así que al invertirlo el
          botón perdía el handler y el calendario nunca abría. */}
      <Hint label="Abrir calendario (Alt + Flecha abajo)">
        <PopoverTrigger asChild>
          <button
            type="button"
            tabIndex={-1}
            disabled={disabled}
            aria-label={ariaLabel}
            className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:hover:bg-transparent"
          >
            <CalendarIcon className={pickerIconClass} aria-hidden="true" />
          </button>
        </PopoverTrigger>
      </Hint>


      <PopoverContent className="w-auto p-0" align="start">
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
            cerrar();
          }}

          autoFocus
          locale={es}
          captionLayout="dropdown"
          startMonth={new Date(1900, 0)}
          endMonth={new Date(2100, 11)}
          className={cn("p-3 pointer-events-auto")}
        />
      </PopoverContent>
    </Popover>
  );
}

export { isoToDisplay };
