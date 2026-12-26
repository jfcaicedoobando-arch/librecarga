import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { rangoLabel } from "@/lib/ui/rangoFechasCopy";

interface Props {
  id: string;
  etiqueta: "desde" | "hasta";
  value: string;
  min?: string;
  max: string;
  onChange: (v: string) => void;
  onInvalidChange: (invalid: boolean) => void;
}

export function RangoFechaEmision({ id, etiqueta, value, min, max, onChange, onInvalidChange }: Props) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-body-sm font-medium text-muted-foreground">
        {rangoLabel("Emisión", etiqueta)}
      </Label>
      <DatePickerMx
        id={id}
        value={value}
        onChange={onChange}
        onInvalidChange={onInvalidChange}
        calendarMin={min}
        calendarMax={max}
        className="w-full"
      />
    </div>
  );
}
