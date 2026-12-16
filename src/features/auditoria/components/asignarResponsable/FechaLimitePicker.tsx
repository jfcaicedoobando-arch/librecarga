import { es } from "date-fns/locale/es";
import { formatFechaDia } from "@/lib/formatters";
import { CalendarIcon } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";

interface Props {
  fechaLimite: Date | undefined;
  onChange: (d: Date | undefined) => void;
}

export function FechaLimitePicker({ fechaLimite, onChange }: Props) {
  const fechaId = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fechaId}>Fecha límite (opcional)</Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button
            id={fechaId}
            variant="outline"
            size="sm"
            className={cn(
              "w-full justify-start text-body-sm h-9",
              !fechaLimite && "text-muted-foreground",
            )}
          >
            <CalendarIcon className="mr-2 h-3.5 w-3.5" />
            {fechaLimite
              ? formatFechaDia(fechaLimite)
              : "Sin fecha límite"}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0" align="start">
          <Calendar
            mode="single"
            selected={fechaLimite}
            onSelect={onChange}
            autoFocus
            locale={es}
          />
          {fechaLimite && (
            <div className="p-2 border-t">
              <Button
                variant="ghost"
                size="sm"
                className="w-full text-body-sm"
                onClick={() => onChange(undefined)}
              >
                Quitar fecha
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  );
}
