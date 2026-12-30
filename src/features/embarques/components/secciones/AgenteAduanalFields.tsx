/**
 * Agente aduanal del embarque + su número de patente (sólo lectura).
 * Opcional al guardar; la carta encomienda lo exige al generarse.
 */
import { useMemo } from "react";
import { Controller } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAgentesAduanales } from "@/features/costeo/hooks/useAgentesAduanales";

const NONE = "__none__";

export function AgenteAduanalFields() {
  const { data: agentes = [] } = useAgentesAduanales();
  const porId = useMemo(() => new Map(agentes.map((a) => [a.id, a])), [agentes]);

  return (
    <Controller
      name="agenteAduanalId"
      render={({ field }) => {
        const actual = field.value ? porId.get(field.value) : undefined;
        // Activos + el ya guardado (aunque esté inactivo) para no perderlo al editar.
        const opciones = agentes.filter((a) => a.activo || a.id === field.value);
        return (
          <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_8rem] gap-4">
            <div className="space-y-2">
              <Label htmlFor="emb-agente-aduanal">Agente Aduanal</Label>
              <Select value={field.value ?? NONE} onValueChange={(v) => field.onChange(v === NONE ? null : v)}>
                <SelectTrigger id="emb-agente-aduanal">
                  <SelectValue placeholder="Sin agente aduanal" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE}>Sin agente aduanal</SelectItem>
                  {field.value && !actual && <SelectItem value={field.value}>Agente guardado</SelectItem>}
                  {opciones.map((a) => (
                    <SelectItem key={a.id} value={a.id}>{a.nombre_completo}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="emb-patente">Número de Patente</Label>
              <Input id="emb-patente" value={actual?.patente ?? ""} placeholder="—" readOnly disabled />
            </div>
          </div>
        );
      }}
    />
  );
}
