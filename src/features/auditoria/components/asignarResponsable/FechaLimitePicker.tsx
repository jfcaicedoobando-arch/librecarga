import { useId } from "react";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { Label } from "@/components/ui/label";
import { formatDateOnlyLocal, parseDateOnlyLocal } from "@/lib/date/dateOnly";

interface Props {
  fechaLimite: Date | undefined;
  onChange: (d: Date | undefined) => void;
  disabled?: boolean;
  onInvalidChange?: (invalid: boolean) => void;
}

export function FechaLimitePicker({ fechaLimite, onChange, disabled, onInvalidChange }: Props) {
  const fechaId = useId();
  const value = fechaLimite ? formatDateOnlyLocal(fechaLimite) : "";
  return (
    <div className="space-y-1.5">
      <Label htmlFor={fechaId}>Fecha límite (opcional)</Label>
      <DatePickerMx
        id={fechaId}
        value={value}
        disabled={disabled}
        onInvalidChange={onInvalidChange}
        onChange={(iso) => onChange(iso ? parseDateOnlyLocal(iso) : undefined)}
        placeholder="Sin fecha límite"
        className="w-full"
      />
    </div>
  );
}
