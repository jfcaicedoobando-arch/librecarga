import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import type { UserRow } from "@/features/admin/services/usuario";
import { RoleChangeAlertDialog, type PendingRoleChange } from "./RoleChangeAlertDialog";

export interface ConfirmacionUsuarioGrupo {
  target: UserRow | null;
  onTargetChange: (u: UserRow | null) => void;
  onConfirm: () => void | Promise<void>;
  isPending: boolean;
}

export interface CambioRolUsuarioGrupo {
  pending: PendingRoleChange | null;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  isPending: boolean;
}

interface Props {
  eliminar: ConfirmacionUsuarioGrupo;
  quitar: ConfirmacionUsuarioGrupo;
  desactivar: ConfirmacionUsuarioGrupo;
  reset: ConfirmacionUsuarioGrupo;
  rol: CambioRolUsuarioGrupo;
}

/**
 * Diálogos del tab de usuarios internos (borrado duro, quitar de organización,
 * desactivar acceso, restablecer contraseña y cambio de rol). Extraído de
 * `UsuariosInternosTab.tsx` (Power of 10 ≤200).
 */
export function UsuariosInternosDialogs({
  eliminar,
  quitar,
  desactivar,
  reset,
  rol,
}: Props) {
  return (
    <>
      <DoubleConfirmDeleteDialog
        open={!!eliminar.target}
        onOpenChange={(open) => {
          if (!open) eliminar.onTargetChange(null);
        }}
        entityName={eliminar.target?.email ?? "este usuario"}
        description={`El usuario ${eliminar.target?.email ?? "seleccionado"} será eliminado permanentemente del sistema y de la organización.`}
        finalDescription="Esta acción eliminará al usuario completamente. No se puede deshacer."
        confirmLabel="Eliminar cuenta"
        onConfirm={eliminar.onConfirm}
        isPending={eliminar.isPending}
      />

      <ConfirmActionDialog
        open={!!quitar.target}
        onOpenChange={(open) => {
          if (!open && !quitar.isPending) quitar.onTargetChange(null);
        }}
        size="md"
        title="Quitar de la organización"
        description={`${quitar.target?.email} perderá el acceso a ${quitar.target?.organizacion_nombre ?? "la organización"}, pero su cuenta y su historial se conservan. Puedes volver a agregarlo después.`}
        confirmLabel="Quitar acceso"
        onConfirm={quitar.onConfirm}
        isPending={quitar.isPending}
      />

      <ConfirmActionDialog
        open={!!desactivar.target}
        onOpenChange={(open) => {
          if (!open && !desactivar.isPending) desactivar.onTargetChange(null);
        }}
        size="md"
        title="¿Desactivar acceso del usuario?"
        description={`${desactivar.target?.email ?? "Este usuario"} no podrá iniciar sesión mientras su acceso esté desactivado. Su cuenta e historial se conservan y podrás reactivarlo después.`}
        confirmLabel="Desactivar acceso"
        variant="destructive"
        onConfirm={desactivar.onConfirm}
        isPending={desactivar.isPending}
      />

      <ConfirmActionDialog
        open={!!reset.target}
        onOpenChange={(open) => {
          if (!open && !reset.isPending) reset.onTargetChange(null);
        }}
        title="¿Restablecer contraseña?"
        description={`Se enviará un correo a ${reset.target?.email ?? "este usuario"} con instrucciones para restablecer su contraseña.`}
        confirmLabel="Enviar correo"
        onConfirm={reset.onConfirm}
        isPending={reset.isPending}
      />

      <RoleChangeAlertDialog
        pendingRole={rol.pending}
        isPending={rol.isPending}
        onConfirm={rol.onConfirm}
        onCancel={rol.onCancel}
      />
    </>
  );
}
