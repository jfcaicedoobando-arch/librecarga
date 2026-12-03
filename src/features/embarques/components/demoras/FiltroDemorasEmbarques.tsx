import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { EmbarqueAlertaFiltro } from "../../hooks/useEmbarquesFilters";

const OPCIONES = [
  { value: "todos", label: "Demoras: todas" },
  { value: "con_demoras", label: "Con demoras" },
  { value: "demoras_sin_autorizar", label: "Con demoras sin autorizar" },
] as const;

/** Filtro del listado por cargos de demora (autorizados o pendientes). */
export function FiltroDemorasEmbarques({ value, onChange }: {
  value: EmbarqueAlertaFiltro; onChange: (v: EmbarqueAlertaFiltro) => void;
}) {
  const actual = OPCIONES.some((o) => o.value === value) ? value : "todos";
  return <div className="mt-3 w-full sm:w-64">
    <Select value={actual} onValueChange={(v) => onChange(v as EmbarqueAlertaFiltro)}>
      <SelectTrigger aria-label="Filtrar por demoras"><SelectValue /></SelectTrigger>
      <SelectContent>
        {OPCIONES.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  </div>;
}
