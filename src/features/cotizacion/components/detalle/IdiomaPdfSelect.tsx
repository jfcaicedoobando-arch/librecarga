import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { IdiomaCotizacionPdf } from "@/pdf/documents/cotizacionIdioma";

interface Props {
  value: IdiomaCotizacionPdf;
  onChange: (idioma: IdiomaCotizacionPdf) => void;
  disabled?: boolean;
}

export function IdiomaPdfSelect({ value, onChange, disabled }: Props) {
  return <Select value={value} onValueChange={(v) => { if (v === "es" || v === "en") onChange(v); }} disabled={disabled}>
    <SelectTrigger className="w-36" aria-label="Idioma del PDF"><SelectValue /></SelectTrigger>
    <SelectContent>
      <SelectItem value="es">Español</SelectItem>
      <SelectItem value="en">Inglés</SelectItem>
    </SelectContent>
  </Select>;
}