import { useState } from "react";
import {
  useUpdateUserRole,
  useDeleteUser,
  useQuitarDeOrganizacion,
  useResetPasswordUsuario,
  useCambiarAccesoUsuario,
} from "@/features/admin/hooks/usuario";
import type { UserRow } from "@/features/admin/services/usuario";
import { useUsuariosInternosTargets } from "./usuariosInternosTargets";

async function runAndClear(fn: () => Promise<unknown>, clear: () => void) {
  try {
    await fn();
    clear();
  } catch {
    // hook notifica
  }
}

/**
 * Estado de objetivos y mutaciones confirmadas para `UsuariosInternosTab`.
 * Extraído para mantener el tab bajo el límite de 200 líneas (Power of 10).
 */
export function useUsuariosInternosAcciones() {
  const targets = useUsuariosInternosTargets();
  const [desactivarTarget, setDesactivarTarget] = useState<UserRow | null>(null);
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);

  const updateRole = useUpdateUserRole();
  const deleteUser = useDeleteUser();
  const quitarDeOrg = useQuitarDeOrganizacion();
  const resetPassword = useResetPasswordUsuario();
  const cambiarAcceso = useCambiarAccesoUsuario();

  const onCambiarAcceso = (u: UserRow, activo: boolean) => {
    if (activo) {
      void cambiarAcceso.mutate({ userId: u.user_id, activo: true });
      return;
    }
    setDesactivarTarget(u);
  };

  return {
    targets,
    desactivarTarget,
    setDesactivarTarget,
    resetTarget,
    setResetTarget,
    onCambiarAcceso,
    deletePending: deleteUser.isPending,
    quitarPending: quitarDeOrg.isPending,
    desactivarPending: cambiarAcceso.isPending,
    resetPending: resetPassword.isPending,
    rolePending: updateRole.isPending,
    onDelete: () =>
      targets.deleteTarget
        ? runAndClear(() => deleteUser.mutateAsync(targets.deleteTarget!.user_id), () => targets.setDeleteTarget(null))
        : Promise.resolve(),
    onQuitar: () =>
      targets.quitarTarget
        ? runAndClear(
            () =>
              quitarDeOrg.mutateAsync({
                userId: targets.quitarTarget!.user_id,
                organizationId: targets.quitarTarget!.organization_id,
              }),
            () => targets.setQuitarTarget(null),
          )
        : Promise.resolve(),
    onDesactivar: () =>
      desactivarTarget
        ? runAndClear(
            () => cambiarAcceso.mutateAsync({ userId: desactivarTarget.user_id, activo: false }),
            () => setDesactivarTarget(null),
          )
        : Promise.resolve(),
    onReset: () =>
      resetTarget
        ? runAndClear(() => resetPassword.mutateAsync(resetTarget.user_id), () => setResetTarget(null))
        : Promise.resolve(),
    onConfirmRole: () => {
      const pendiente = targets.pendingRole;
      if (!pendiente) return Promise.resolve();
      return runAndClear(
        () =>
          updateRole.mutateAsync({
            userId: pendiente.user.user_id,
            newRole: pendiente.newRole,
            // U-02: el cambio se acota a la organización de la fila editada.
            organizationId: pendiente.user.organization_id,
          }),
        () => targets.setPendingRole(null),
      );
    },
  };
}
