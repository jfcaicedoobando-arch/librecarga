/**
 * Hooks para la Card "Migración de roles legacy" en `/admin/auditoria`.
 * Encapsula `useQuery` (vista previa) y `useMutation` (ejecución).
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { queryKeys } from "@/lib/query";
import { getErrorMessage } from "@/lib/errors";
import {
  migrarRolesLegacyDryRun,
  migrarRolesLegacyEjecutar,
  type MigrarRolesLegacyDryRun,
  type MigrarRolesLegacyResult,
} from "@/features/admin/services/migrarRolesLegacy";

export function useMigrarRolesLegacyDryRun(enabled: boolean) {
  return useQuery<MigrarRolesLegacyDryRun>({
    queryKey: queryKeys.admin.migrarRolesLegacyDryRun,
    queryFn: migrarRolesLegacyDryRun,
    enabled,
    staleTime: 30_000,
  });
}

export interface UseMigrarRolesLegacyOptions {
  onSuccess?: (data: MigrarRolesLegacyResult) => void;
}

export function useMigrarRolesLegacy(options: UseMigrarRolesLegacyOptions = {}) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: migrarRolesLegacyEjecutar,
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: queryKeys.admin.migrarRolesLegacyDryRun });
      qc.invalidateQueries({ queryKey: queryKeys.usuarios.all });
      qc.invalidateQueries({ queryKey: queryKeys.admin.orgMembersAll });
      notifySuccess(undefined, {
        title: `Migración completada: ${data.total_migrados} rol(es) actualizado(s).`,
      });
      options.onSuccess?.(data);
    },
    onError: (err) => {
      notifyError(undefined, {
        title: "No se pudo migrar los roles legacy",
        description: getErrorMessage(err),
        error: err,
        method: "USE_MIGRAR_ROLES_LEGACY",
      });
    },
  });
}
