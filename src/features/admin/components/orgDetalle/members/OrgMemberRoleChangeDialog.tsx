import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import type { MemberRow } from "@/features/admin/hooks";
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from "@/features/admin/domain/roles/roleCatalog";
import type { AppRole } from "@/types/appRole";

export interface PendingMemberRole {
  member: MemberRow;
  newRole: AppRole;
}

interface Props {
  pendingRole: PendingMemberRole | null;
  isPending: boolean;
  onConfirm: () => Promise<void>;
  onCancel: () => void;
}

/**
 * Confirmación explícita al cambiar el rol de un miembro de organización,
 * mostrando la descripción del rol destino desde `ROLE_DESCRIPTIONS`.
 */
export function OrgMemberRoleChangeDialog({ pendingRole, isPending, onConfirm, onCancel }: Props) {
  return (
    <ConfirmActionDialog
      open={!!pendingRole}
      onOpenChange={(open) => {
        if (!open && !isPending) onCancel();
      }}
      title="¿Cambiar rol del miembro?"
      description={
        pendingRole ? (
          <div className="space-y-2">
            <p>
              Vas a cambiar el rol de{" "}
              <strong>{pendingRole.member.email ?? pendingRole.member.user_id}</strong> de{" "}
              <strong>{ROLE_LABELS[pendingRole.member.role] ?? pendingRole.member.role}</strong> a{" "}
              <strong>{ROLE_LABELS[pendingRole.newRole] ?? pendingRole.newRole}</strong>.
            </p>
            <p className="rounded-md border bg-muted/40 p-2.5 text-body-sm text-muted-foreground">
              {ROLE_DESCRIPTIONS[pendingRole.newRole]}
            </p>
          </div>
        ) : null
      }
      confirmLabel="Confirmar cambio"
      isPending={isPending}
      onConfirm={onConfirm}
    />
  );
}
