import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DetailRow } from "../DetailRow";
import { nombreDesdeEmail } from "@/lib/formatters";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { hasRole } from "@/lib/access/permissionMatrix";
import { queryKeys } from "@/lib/query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { getErrorMessage } from "@/lib/errors";
import { useOperadoresDistintos } from "@/features/catalogos/hooks/useOperadoresDistintos";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import {
  actualizarResponsableOperativoEmbarque,
  listarUsuariosOrgEmbarque,
} from "@/features/embarques/services/embarqueDirectMutations";

const PLACEHOLDER = "—";
const ROLES_EDITOR_RESPONSABLE = ["admin", "admin_org", "super_admin", "gerente_operaciones"] as const;
const ROLES_OPERATIVOS = new Set(["operador", "coordinador_logistico", "gerente_operaciones", "admin", "admin_org"]);

export function ResponsableOperativoField({ embarque }: { embarque: EmbarqueRow }) {
  const { user, effectiveRole } = useAuth();
  const { organizationId } = useOrgActiva();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const puedeEditar = hasRole(ROLES_EDITOR_RESPONSABLE, effectiveRole);

  const { data: operadoresExistentes = [] } = useOperadoresDistintos();
  const { data: usuariosOrg = [] } = useQuery({
    queryKey: ["embarque-responsables-org", organizationId],
    enabled: puedeEditar && Boolean(organizationId),
    staleTime: 60_000,
    queryFn: listarUsuariosOrgEmbarque,
  });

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

  const actual = embarque.operador?.trim() ?? "";
  const handleChange = async (nuevo: string) => {
    if (!nuevo || nuevo === actual || saving) return;
    setSaving(true);
    try {
      await actualizarResponsableOperativoEmbarque(
        embarque.id,
        nuevo,
        embarque.operador,
        organizationId,
        user?.email || user?.id || "sistema",
      );
      qc.invalidateQueries({ queryKey: queryKeys.embarques.all });
      qc.invalidateQueries({ queryKey: queryKeys.embarques.detail(embarque.id) });
      qc.invalidateQueries({ queryKey: queryKeys.embarques.single(embarque.id) });
      qc.invalidateQueries({ queryKey: queryKeys.embarques.notas(embarque.id) });
      qc.invalidateQueries({ queryKey: queryKeys.operaciones.all });
      notifySuccess(undefined, { title: "Responsable operativo actualizado" });
    } catch (e) {
      notifyError(undefined, { title: "No se pudo actualizar el responsable operativo", description: getErrorMessage(e), error: e });
    } finally {
      setSaving(false);
    }
  };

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
