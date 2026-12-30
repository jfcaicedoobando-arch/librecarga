import type { DocumentoEmbarqueRow, EmbarqueRow } from "@/features/embarques/types/embarque";
import { useEmbarqueDocumentosActions } from "@/features/embarques/hooks/useEmbarqueDocumentosActions";
import type { VerificacionDocumentalPendiente } from "../../hooks/useDocsFaltantesParaEstado";
import { TerminacionServicio } from "../servicio/TerminacionServicio";
import { AvisoVerificacionDocumental } from "../tabDocumentos/AvisoVerificacionDocumental";
import { TabDocumentos } from "../TabDocumentos";

interface Props {
  embarque: EmbarqueRow;
  documentos: DocumentoEmbarqueRow[];
  docsFaltantes?: string[];
  docsSinVerificar?: boolean;
  avisoDocumentos?: VerificacionDocumentalPendiente;
  siguienteEstado?: string | null;
  canEdit: boolean;
}

export default function DocumentosDetalleContenido({ embarque, documentos, docsFaltantes, docsSinVerificar, avisoDocumentos, siguienteEstado, canEdit }: Props) {
  const docs = useEmbarqueDocumentosActions(embarque, embarque.id);
  return (
    <>
      <AvisoVerificacionDocumental estado={avisoDocumentos} />
      <TerminacionServicio embarque={embarque} documentos={documentos} canEdit={canEdit} />
      <TabDocumentos
        embarqueId={embarque.id}
        modo={embarque.modo}
        documentos={documentos}
        docsFaltantes={docsFaltantes}
        docsSinVerificar={docsSinVerificar}
        siguienteEstado={siguienteEstado}
        canEdit={canEdit}
        uploadingDocId={docs.uploadDoc.isPending ? docs.uploadDoc.variables?.docId ?? null : null}
        downloadingDocId={docs.downloadingDocId}
        deletingDocId={docs.deleteDoc.isPending ? docs.deleteDoc.variables?.docId ?? null : null}
        togglingNoAplicaDocId={docs.setNoAplica.isPending ? docs.setNoAplica.variables?.docId ?? null : null}
        rechazandoDocId={docs.rechazarDoc.isPending ? docs.rechazarDoc.variables?.docId ?? null : null}
        onUpload={docs.handleUpload}
        onDownload={docs.handleDownload}
        onDelete={docs.handleDeleteDoc}
        onToggleNoAplica={docs.handleToggleNoAplica}
        onRechazar={docs.handleRechazarDoc}
      />
    </>
  );
}
