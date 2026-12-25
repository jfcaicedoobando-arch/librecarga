import { es } from "react-day-picker/locale/es";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { PopoverContent } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { esDiaInhabilMx } from "@/lib/date/festivosMx";
import { dateToIso, isoToDate } from "./date-picker-mx-helpers";

interface Props {
  horaId: string;
  iso: string;
  hora: string;
  avisarInhabil: boolean;
  onSelectDate: (iso: string) => void;
  onChangeHora: (hora: string) => void;
  onDone: () => void;
}

/** Contenido del popover de `DateTimePickerMx` (extraído por Power of 10). */
export function DateTimePickerMxPopoverContent({
  horaId, iso, hora, avisarInhabil, onSelectDate, onChangeHora, onDone,
}: Props) {
  return (
    <PopoverContent className="w-auto p-0 pointer-events-auto" align="start">
      <Calendar
        mode="single"
        selected={isoToDate(iso)}
        defaultMonth={isoToDate(iso)}
        onSelect={(d) => onSelectDate(d ? dateToIso(d) : "")}
        modifiers={avisarInhabil ? { inhabil: (d: Date) => esDiaInhabilMx(dateToIso(d)) } : undefined}
        modifiersClassNames={avisarInhabil ? { inhabil: "text-warning" } : undefined}
        autoFocus
        locale={es}
        captionLayout="dropdown"
        startMonth={new Date(1900, 0)}
        endMonth={new Date(2100, 11)}
        className={cn("p-3 pointer-events-auto")}
      />
      <div className="border-t p-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <label htmlFor={horaId} className="text-body-sm text-muted-foreground">Hora</label>
          <Input
            id={horaId}
            type="time"
            value={hora}
            onChange={(e) => onChangeHora(e.target.value)}
            className="h-11 md:h-9 w-32"
          />
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={onDone}>
          Listo
        </Button>
      </div>
    </PopoverContent>
  );
}
