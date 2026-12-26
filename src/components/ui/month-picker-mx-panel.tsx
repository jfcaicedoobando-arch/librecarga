/** Rejilla de meses del popover de `MonthPickerMx` (extraída por Power of 10). */
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { hoyMx } from "@/lib/date/mx";
import { MAX_YEAR, MIN_YEAR } from "./date-picker-mx-helpers";
import { MESES_ES_SHORT } from "./month-picker-mx-valor";

interface Props {
  /** `YYYY-MM` seleccionado (o vacío). */
  value: string;
  min?: string;
  max?: string;
  onSelect: (ym: string) => void;
}

export function MonthPickerMxPanel({ value, min, max, onSelect }: Props) {
  const parsed = /^\d{4}-\d{2}$/.test(value)
    ? { year: Number(value.slice(0, 4)), month: Number(value.slice(5, 7)) }
    : null;
  const minYear = Math.max(MIN_YEAR, min ? Number(min.slice(0, 4)) : MIN_YEAR);
  const maxYear = Math.min(MAX_YEAR, max ? Number(max.slice(0, 4)) : MAX_YEAR);
  const defaultYear = Math.min(maxYear, Math.max(minYear, Number(hoyMx().slice(0, 4))));
  const [viewYear, setViewYear] = useState<number>(parsed?.year ?? defaultYear);

  useEffect(() => {
    if (parsed?.year) setViewYear(parsed.year);
  }, [parsed?.year]);

  return (
    <>
      <div className="flex items-center justify-between mb-2">
        <Button
          type="button"
          variant="ghost" size="icon"
          className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
          disabled={viewYear <= minYear}
          onClick={() => setViewYear((y) => Math.max(minYear, y - 1))}
          aria-label="Año anterior"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Button>
        <div className="text-body font-medium tabular-nums">{viewYear}</div>
        <Button
          type="button"
          variant="ghost" size="icon"
          className="min-h-11 min-w-11 md:h-7 md:w-7 md:min-h-0 md:min-w-0"
          disabled={viewYear >= maxYear}
          onClick={() => setViewYear((y) => Math.min(maxYear, y + 1))}
          aria-label="Año siguiente"
        >
          <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {MESES_ES_SHORT.map((label, idx) => {
          const ym = `${viewYear}-${String(idx + 1).padStart(2, "0")}`;
          const outOfRange = Boolean((min && ym < min) || (max && ym > max));
          return (
            <Button
              key={label}
              type="button"
              variant={parsed?.year === viewYear && parsed?.month === idx + 1 ? "default" : "ghost"}
              size="sm"
              disabled={outOfRange}
              className="min-h-11 md:min-h-0 md:h-8 text-body-sm"
              onClick={() => onSelect(ym)}
            >
              {label}
            </Button>
          );
        })}
      </div>
    </>
  );
}
