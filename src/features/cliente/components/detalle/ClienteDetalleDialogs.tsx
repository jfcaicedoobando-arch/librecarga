import DialogContacto from "@/features/cliente/components/DialogContacto";
import DialogEditarCliente from "@/features/cliente/components/DialogEditarCliente";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";

interface Props {
  cliente: Parameters<typeof DialogEditarCliente>[0]["cliente"];
  contactDialogOpen: boolean;
  setContactDialogOpen: (v: boolean) => void;
  editingContacto: Parameters<typeof DialogContacto>[0]["contacto"];
  handleSaveContacto: Parameters<typeof DialogContacto>[0]["onSave"];
  isContactSaving: boolean;
  editClienteOpen: boolean;
  setEditClienteOpen: (v: boolean) => void;
  handleSaveCliente: Parameters<typeof DialogEditarCliente>[0]["onSave"];
  isClientSaving: boolean;
  deleteDialogOpen: boolean;
  closeDeleteDialog: (v: boolean) => void;
  confirmDelete: () => void;
  isContactDeleting: boolean;
}

export function ClienteDetalleDialogs(p: Props) {
  return (
    <>
      <DialogContacto
        open={p.contactDialogOpen}
        onOpenChange={p.setContactDialogOpen}
        contacto={p.editingContacto}
        onSave={p.handleSaveContacto}
        isSaving={p.isContactSaving}
      />

      <DialogEditarCliente
        open={p.editClienteOpen}
        onOpenChange={p.setEditClienteOpen}
        cliente={p.cliente}
        onSave={p.handleSaveCliente}
        isSaving={p.isClientSaving}
      />

      <DoubleConfirmDeleteDialog
        open={p.deleteDialogOpen}
        onOpenChange={p.closeDeleteDialog}
        entityName="este contacto"
        description="El contacto dejará de aparecer en la ficha del cliente. ¿Deseas continuar?"
        finalDescription="El contacto se enviará a la Papelera. Administración podrá restaurarlo mientras no se purgue definitivamente."
        onConfirm={p.confirmDelete}
        isPending={p.isContactDeleting}
      />
    </>
  );
}
