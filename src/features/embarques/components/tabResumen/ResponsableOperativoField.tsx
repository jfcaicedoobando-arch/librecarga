import { useMemo } from "react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DetailRow } from "../DetailRow";
import { nombreDesdeEmail } from "@/lib/formatters";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { useResponsableOperativoField } from "@/features/embarques/hooks/useResponsableOperativoField";

const PLACEHOLDER = "—";
const ROLES_OPERATIVOS = new Set(["operador", "coordinador_logistico", "gerente_operaciones", "admin", "admin_org"]);

export function ResponsableOperativoField({ embarque }: { embarque: EmbarqueRow }) {
  const {
    puedeEditar,
    operadoresExistentes,
    usuariosOrg,
    actual,
    saving,
    handleChange,
  } = useResponsableOperativoField(embarque);

  const opciones = useMemo(() => {
    const map = new Map<string, { value: string; label: string }>();
    const agregar = (raw: string | null | undefined) => {
      const val = raw?.trim();
      if (!val) return;
      const label = nombreDesdeEmail(val) || val;
      const key = label.toLowerCase();
      if (!map.has(key)) map.set(key, { value: val, label });
    };
    agregar(embarque.operador);
    for (const op of operadoresExistentes) agregar(op);
    for (const u of usuariosOrg) {
      if (ROLES_OPERATIVOS.has(u.role)) agregar(u.nombre);
    }
    return [...map.values()].sort((a, b) => a.label.localeCompare(b.label, "es", { sensitivity: "base" }));
  }, [embarque.operador, operadoresExistentes, usuariosOrg]);

  if (!puedeEditar) {
    return <DetailRow label="Responsable operativo" value={nombreDesdeEmail(embarque.operador) || PLACEHOLDER} />;
  }

  return (
    <DetailRow
      label="Responsable operativo"
      value={
        <Select value={actual || undefined} disabled={saving} onValueChange={(v) => void handleChange(v)}>
          <SelectTrigger aria-label="Responsable operativo" className="h-8 w-full max-w-[240px]">
            <SelectValue placeholder="Sin asignar" />
          </SelectTrigger>
          <SelectContent>
            {opciones.map((o) => (
              <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      }
    />
  );
}
