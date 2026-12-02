import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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

const ROLES_EDITOR_RESPONSABLE = ["admin", "admin_org", "super_admin", "gerente_operaciones"] as const;

export function useResponsableOperativoField(embarque: EmbarqueRow) {
  const { user, effectiveRole } = useAuth();
  const { organizationId } = useOrgActiva();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const puedeEditar = hasRole(ROLES_EDITOR_RESPONSABLE, effectiveRole);

  const { data: operadoresExistentes = [] } = useOperadoresDistintos();
  const { data: usuariosOrg = [] } = useQuery({
    queryKey: queryKeys.embarques.responsablesOrg(organizationId),
    enabled: puedeEditar && Boolean(organizationId),
    staleTime: 60_000,
    queryFn: listarUsuariosOrgEmbarque,
  });

  const actual = (embarque.operador || "").trim();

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
      qc.invalidateQueries({ queryKey: queryKeys.operaciones.stats() });
      notifySuccess(undefined, { title: "Responsable operativo actualizado" });
    } catch (e) {
      notifyError(undefined, { title: "No se pudo actualizar el responsable operativo", description: getErrorMessage(e), error: e });
    } finally {
      setSaving(false);
    }
  };

  return { puedeEditar, operadoresExistentes, usuariosOrg, actual, saving, handleChange };
}
