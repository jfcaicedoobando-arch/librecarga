/**
 * Campos principales del formulario de actividad: tipo, fecha, asunto y
 * descripción. Extraído de `NuevaActividadDialog` para mantenerlo compacto.
 */
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateTimePickerMx } from "@/components/ui/date-time-picker-mx";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { ACTIVIDAD_TIPOS, type CrmActividadTipo } from "@/features/crm/hooks";

interface Props {
  tipo: CrmActividadTipo;
  onTipo: (t: CrmActividadTipo) => void;
  fecha: string;
  onFecha: (v: string) => void;
  onFechaInvalidaChange?: (invalid: boolean) => void;
  disabled?: boolean;
  asunto: string;
  onAsunto: (v: string) => void;
  errorAsunto: boolean;
  desc: string;
  onDesc: (v: string) => void;
}

export default function ActividadCamposFormulario({
  tipo, onTipo, fecha, onFecha, onFechaInvalidaChange, disabled, asunto, onAsunto, errorAsunto, desc, onDesc,
}: Props) {
  const fechaId = `nueva-actividad-fecha-${useId()}`;
  return (
    <>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="nueva-actividad-tipo">Tipo</Label>
          <Select value={tipo} onValueChange={(v) => onTipo(v as CrmActividadTipo)}>
            <SelectTrigger id="nueva-actividad-tipo"><SelectValue /></SelectTrigger>
            <SelectContent>
              {ACTIVIDAD_TIPOS.map((t) => <SelectItem key={t} value={t}>{t}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor={fechaId}>Fecha programada</Label>
          <DateTimePickerMx
            id={fechaId}
            value={fecha}
            onChange={onFecha}
            onInvalidChange={onFechaInvalidaChange}
            disabled={disabled}
          />
        </div>
      </div>
      <div className="space-y-1">
        <Label htmlFor="nueva-actividad-asunto" className="flex items-center">
          Asunto<span className="text-destructive ml-0.5">*</span>
        </Label>
        <Input
          id="nueva-actividad-asunto"
          value={asunto}
          onChange={(e) => onAsunto(e.target.value)}
          placeholder="Llamar a cliente, enviar cotización…"
          aria-invalid={errorAsunto ? true : undefined}
          aria-describedby={errorAsunto ? "nueva-actividad-asunto-error" : undefined}
        />
        {errorAsunto && (
          <p id="nueva-actividad-asunto-error" className="text-label text-destructive">
            Escribe el asunto de la actividad.
          </p>
        )}
      </div>
      <div className="space-y-1">
        <Label htmlFor="nueva-actividad-descripcion">Descripción</Label>
        <Textarea id="nueva-actividad-descripcion" rows={3} value={desc} onChange={(e) => onDesc(e.target.value)} />
      </div>
    </>
  );
}
