import type { ClienteFormData as ClienteData } from "@/features/cliente/hooks/useClienteDetalleController.types";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/FormField";

export type { ClienteData };

export type FieldKey = keyof Pick<
  ClienteData,
  "nombre" | "rfc" | "direccion" | "ciudad" | "estado" | "cp" | "contacto" | "email" | "telefono"
>;

interface TextFieldProps {
  label: string;
  field: FieldKey;
  form: ClienteData;
  setForm: (f: (p: ClienteData) => ClienteData) => void;
  full?: boolean;
  required?: boolean;
}

export function TextField({ label, field, form, setForm, full, required }: TextFieldProps) {
  const inputId = `editar-cliente-${field}`;
  return (
    <FormField label={label} htmlFor={inputId} required={required} span={full ? 2 : 1}>
      <Input
        aria-required={required || undefined}
        value={form[field]}
        onChange={(e) =>
          setForm((p) => ({
            ...p,
            [field]: field === "nombre" ? e.target.value.toLocaleUpperCase("es-MX") : e.target.value,
          }))
        }
      />
    </FormField>
  );
}
