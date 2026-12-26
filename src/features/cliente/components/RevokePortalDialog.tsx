import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import type { ClientUserEnriched } from "@/features/cliente/services/usuarios";

interface Props {
  usuario: ClientUserEnriched | null;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (id: string) => void;
}

export function RevokePortalDialog({ usuario, isPending, onClose, onConfirm }: Props) {
  if (!usuario) return null;
  return (
    <ConfirmActionDialog
      open
      onOpenChange={(open) => { if (!open && !isPending) onClose(); }}
      title="¿Revocar acceso al portal?"
      description={`${usuario.email} perderá acceso de inmediato al portal del cliente.`}
      confirmLabel="Revocar acceso"
      variant="destructive"
      isPending={isPending}
      onConfirm={() => onConfirm(usuario.id)}
    />
  );
}
