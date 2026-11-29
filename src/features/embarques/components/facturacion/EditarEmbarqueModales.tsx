import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { RevisionFiscalEmbarque } from "@/features/embarques/components/facturacion/RevisionFiscalEmbarque";
import type { PropuestaRevisionFiscalEmbarque } from "../../services/evaluacionFiscalEmbarque";

export function EditarEmbarqueModales({
  revisionFiscal,
  clientes,
  responderRevisionFiscal,
  margenConfirmacion,
  responderMargenConfirmacion,
}: {
  revisionFiscal: PropuestaRevisionFiscalEmbarque | null;
  clientes: { id: string; nombre: string }[];
  responderRevisionFiscal: (motivo: string | null) => void;
  margenConfirmacion: string | null;
  responderMargenConfirmacion: (ok: boolean) => void;
}) {
  return (
    <>
      <RevisionFiscalEmbarque
        propuesta={revisionFiscal}
        clientes={clientes}
        responder={responderRevisionFiscal}
      />
      <ConfirmActionDialog
        open={Boolean(margenConfirmacion)}
        onOpenChange={(open) => { if (!open) responderMargenConfirmacion(false); }}
        title="Confirmar guardado con margen bajo"
        description={margenConfirmacion ?? ""}
        confirmLabel="Autorizar y guardar"
        onConfirm={() => responderMargenConfirmacion(true)}
      />
    </>
  );
}
