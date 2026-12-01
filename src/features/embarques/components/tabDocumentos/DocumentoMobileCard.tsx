import { Ban, Download, RotateCcw, Trash2, Upload, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DocumentoEmbarqueRow } from "@/features/embarques/hooks";
import { getDocEstadoColorClass } from "@/lib/ui/uiMappings";

const ESTADO_BADGE_VARIANT: Record<string, "success" | "warning" | "destructive" | "secondary" | "outline"> = {
  Recibido: "success",
  Aprobado: "success",
  Pendiente: "warning",
  Rechazado: "destructive",
  "No aplica": "secondary",
};

interface Props {
  doc: DocumentoEmbarqueRow;
  canEdit: boolean;
  uploadingDocId: string | null;
  downloadingDocId: string | null;
  deletingDocId?: string | null;
  togglingNoAplicaDocId?: string | null;
  rechazandoDocId?: string | null;
  onUpload: (docId: string, file: File) => void;
  onDownload: (archivo: string, docId: string) => void;
  onDelete?: (doc: DocumentoEmbarqueRow) => void;
  onToggleNoAplica?: (doc: DocumentoEmbarqueRow) => void;
  onRequestDelete: (doc: DocumentoEmbarqueRow) => void;
  onRequestRechazo?: (doc: DocumentoEmbarqueRow) => void;
}

function DocumentoArchivoActions({
  doc, canEdit, downloadingDocId, deletingDocId, rechazandoDocId,
  onDownload, onDelete, onRequestDelete, onRequestRechazo,
}: Pick<Props, "doc" | "canEdit" | "downloadingDocId" | "deletingDocId" | "rechazandoDocId" | "onDownload" | "onDelete" | "onRequestDelete" | "onRequestRechazo">) {
  if (!doc.archivo) return null;
  return (
    <>
      <Button variant="ghost" size="sm" className="min-h-10" loading={downloadingDocId === doc.id} onClick={() => onDownload(doc.archivo!, doc.id)}>
        {downloadingDocId !== doc.id && <Download className="h-4 w-4 mr-1" />}
        Descargar
      </Button>
      {canEdit && onRequestRechazo && (
        <Button variant="ghost" size="sm" className="min-h-10 text-warning" loading={rechazandoDocId === doc.id} onClick={() => onRequestRechazo(doc)}>
          {rechazandoDocId !== doc.id && <XCircle className="h-4 w-4 mr-1" />}
          Rechazar
        </Button>
      )}
      {canEdit && onDelete && (
        <Button variant="ghost" size="sm" className="min-h-10 text-destructive" loading={deletingDocId === doc.id} onClick={() => onRequestDelete(doc)}>
          {deletingDocId !== doc.id && <Trash2 className="h-4 w-4 mr-1" />}
          Eliminar
        </Button>
      )}
    </>
  );
}

export function DocumentoMobileCard(props: Props) {
  const {
    doc, canEdit, uploadingDocId, togglingNoAplicaDocId, onUpload, onToggleNoAplica,
  } = props;
  const esObligatorio = doc.nombre === "BL Master";
  const esNoAplica = doc.estado === "No aplica";
  const puedeMarcarNoAplica = canEdit && !!onToggleNoAplica && !doc.archivo && !esObligatorio;
  const variant = ESTADO_BADGE_VARIANT[doc.estado] ?? "outline";

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-body">{doc.nombre}</span>
            {esObligatorio && <Badge variant="outline" className="text-label font-normal">Obligatorio</Badge>}
          </div>
          {doc.notas && <p className="mt-0.5 text-body-sm text-muted-foreground">{doc.notas}</p>}
        </div>
        <Badge variant={variant} className="shrink-0 gap-1.5 font-medium">
          <span className={`h-2 w-2 rounded-full ${getDocEstadoColorClass(doc.estado)}`} aria-hidden />
          {doc.estado}
        </Badge>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {canEdit && !esNoAplica && (
          <Button
            variant="outline"
            size="sm"
            className="min-h-10"
            loading={uploadingDocId === doc.id}
            onClick={() => {
              const input = document.createElement("input");
              input.type = "file";
              input.onchange = (ev) => {
                const file = (ev.target as HTMLInputElement).files?.[0];
                if (file) onUpload(doc.id, file);
              };
              input.click();
            }}
          >
            {uploadingDocId !== doc.id && <Upload className="h-4 w-4 mr-1" />}
            {doc.archivo ? "Reemplazar" : "Subir"}
          </Button>
        )}
        {puedeMarcarNoAplica && (
          <Button variant="ghost" size="sm" className="min-h-10" loading={togglingNoAplicaDocId === doc.id} onClick={() => onToggleNoAplica!(doc)}>
            {togglingNoAplicaDocId !== doc.id && (esNoAplica ? <RotateCcw className="h-3.5 w-3.5 mr-1" /> : <Ban className="h-3.5 w-3.5 mr-1" />)}
            {esNoAplica ? "Pendiente" : "No aplica"}
          </Button>
        )}
        <DocumentoArchivoActions {...props} />
      </div>
    </div>
  );
}
