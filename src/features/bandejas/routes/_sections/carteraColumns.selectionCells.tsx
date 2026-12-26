import { useId } from "react";
import { Hint } from "@/components/shared/Hint";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

export function CarteraSelectAllCheckbox({
  checked,
  onCheckedChange,
}: {
  checked: boolean | "indeterminate";
  onCheckedChange: (value: boolean) => void;
}) {
  const checkboxId = useId();
  return (
    <Label
      htmlFor={checkboxId}
      className="flex h-9 w-full cursor-pointer items-center justify-center"
      data-no-row-nav
      onClick={(e) => e.stopPropagation()}
    >
      <Checkbox
        id={checkboxId}
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(!!value)}
        aria-label="Seleccionar todas"
      />
    </Label>
  );
}

export function CarteraSelectRowCheckbox({
  canSelect,
  checked,
  motivo,
  numero,
  onToggle,
}: {
  canSelect: boolean;
  checked: boolean;
  motivo?: string | null;
  numero: string | null;
  onToggle: (value: boolean) => void;
}) {
  const checkboxId = useId();
  return (
    <Label
      htmlFor={checkboxId}
      className="flex h-9 w-full cursor-pointer items-center justify-center"
      data-no-row-nav
      onClick={(e) => e.stopPropagation()}
    >
      <Hint label={motivo}>
        <span
          tabIndex={canSelect ? undefined : 0}
          aria-label={motivo ?? undefined}
          data-pue-review={!canSelect || undefined}
        >
          <Checkbox
            id={checkboxId}
            disabled={!canSelect}
            checked={checked}
            onCheckedChange={(value) => onToggle(!!value)}
            aria-label={`Seleccionar factura ${numero ?? ""}`}
          />
        </span>
      </Hint>
    </Label>
  );
}
