/**
 * Selector de entidad (lead u oportunidad) con error accesible.
 * Vive fuera de `NuevaActividadDialog` para mantener el diálogo simple.
 */
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import type { CrmEntidadTipo } from "@/features/crm/hooks";
import { LeadComboboxCrm, OportunidadComboboxCrm } from "@/features/crm/components/comboboxes/EntidadComboboxCrm";

interface SelectorEntidadProps {
  entidadTipo: CrmEntidadTipo;
  entidadId: string;
  error: boolean;
  onTipo: (t: CrmEntidadTipo) => void;
  onId: (id: string) => void;
}

export default function SelectorEntidadActividad({ entidadTipo, entidadId, error, onTipo, onId }: SelectorEntidadProps) {
  const esLead = entidadTipo === "lead";
  const entidadLabel = esLead ? "Lead" : "Oportunidad";
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div className="space-y-1">
        <Label htmlFor="nueva-actividad-entidad-tipo">Tipo de entidad</Label>
        <Select value={entidadTipo} onValueChange={(v) => onTipo(v as CrmEntidadTipo)}>
          <SelectTrigger id="nueva-actividad-entidad-tipo"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="lead">Lead</SelectItem>
            <SelectItem value="oportunidad">Oportunidad</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="nueva-actividad-entidad-id" className="flex items-center">
          {entidadLabel}
          <span className="text-destructive ml-0.5">*</span>
        </Label>
        <div aria-describedby={error ? "nueva-actividad-entidad-error" : undefined}>
          {esLead ? (
            <LeadComboboxCrm id="nueva-actividad-entidad-id" ariaLabel={entidadLabel} value={entidadId} onChange={onId} />
          ) : (
            <OportunidadComboboxCrm id="nueva-actividad-entidad-id" ariaLabel={entidadLabel} value={entidadId} onChange={onId} />
          )}
        </div>
        {error && (
          <p id="nueva-actividad-entidad-error" className="text-label text-destructive">
            Selecciona {esLead ? "el lead" : "la oportunidad"} a la que pertenece.
          </p>
        )}
      </div>
    </div>
  );
}
