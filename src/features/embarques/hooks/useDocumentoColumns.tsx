import { useMemo } from "react";
import { Upload, Download, Trash2, Ban, RotateCcw, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import type { DocumentoEmbarqueRow } from "@/features/embarques/hooks";
import { getDocEstadoColorClass } from "@/lib/ui/uiMappings";
import { Hint } from "@/components/shared/Hint";

const DOCUMENTOS_OBLIGATORIOS = new Set(["BL Master"]);

const ESTADO_BADGE_VARIANT: Record<string, "success" | "warning" | "destructive" | "secondary" | "outline"> = {
  Recibido: "success",
  Aprobado: "success",
  Pendiente: "warning",
  Rechazado: "destructive",
  "No aplica": "secondary",
};

function nombreArchivoVisible(ruta?: string | null): string | null {
  if (!ruta) return null;
  const partes = ruta.split("/");
  const nombre = partes.at(-1) || "";
  if (!nombre) return null;
  return partes[0] === "embarques" && partes.length === 4
    ? nombre.replace(/^[a-f0-9]{12}-(?=.)/, "")
    : nombre;
}

interface Options {
  canEdit: boolean;
  uploadingDocId: string | null;
  downloadingDocId: string | null;
  deletingDocId?: string | null;
  togglingNoAplicaDocId?: string | null;
  onUpload: (docId: string, file: File) => void;
  onDownload: (archivo: string, docId: string) => void;
  onDelete?: (doc: DocumentoEmbarqueRow) => void;
  onToggleNoAplica?: (doc: DocumentoEmbarqueRow) => void;
  onRequestDelete: (doc: DocumentoEmbarqueRow) => void;
  rechazandoDocId?: string | null;
  onRequestRechazo?: (doc: DocumentoEmbarqueRow) => void;
}

export function useDocumentoColumns(opts: Options): ColumnDef<DocumentoEmbarqueRow, unknown>[] {
  const {
    canEdit, uploadingDocId, downloadingDocId, deletingDocId, togglingNoAplicaDocId,
    onUpload, onDownload, onDelete, onToggleNoAplica, onRequestDelete,
    rechazandoDocId, onRequestRechazo,
  } = opts;
  return useMemo<ColumnDef<DocumentoEmbarqueRow, unknown>[]>(() => defineColumns<DocumentoEmbarqueRow>([
    {
      id: "nombre",
      header: "Documento",
      meta: { className: "font-medium" },
      cell: ({ row }) => {
        const doc = row.original;
        const archivo = nombreArchivoVisible(doc.archivo);
        return (
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span>{doc.nombre}</span>
              {DOCUMENTOS_OBLIGATORIOS.has(doc.nombre) && (
                <Badge variant="outline" className="text-label font-normal">Obligatorio</Badge>
              )}
            </div>
            {archivo && (
              <Hint label={archivo}>
                <span className="truncate text-label font-normal text-muted-foreground max-w-[240px]">
                  {archivo}
                </span>
              </Hint>
            )}
          </div>
        );
      },
    },
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => {
        const estado = row.original.estado;
        const variant = ESTADO_BADGE_VARIANT[estado] ?? "outline";
        return (
          <Badge variant={variant} className="gap-1.5 font-medium">
            <span className={`h-2 w-2 rounded-full ${getDocEstadoColorClass(estado)}`} aria-hidden />
            {estado}
          </Badge>
        );
      },
    },
    { id: "notas", header: "Notas", meta: { className: "text-body text-muted-foreground" }, cell: ({ row }) => row.original.notas || "—" },
    {
      id: "acciones",
      header: "Acciones",
      cell: ({ row }) => {
        const doc = row.original;
        const esObligatorio = DOCUMENTOS_OBLIGATORIOS.has(doc.nombre);
        const esNoAplica = doc.estado === "No aplica";
        const puedeMarcarNoAplica =
          canEdit && !!onToggleNoAplica && !doc.archivo && !esObligatorio;
        return (
          <div className="flex flex-wrap items-center gap-1.5">
            {canEdit && !esNoAplica && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-9"
                aria-label={`${doc.archivo ? "Reemplazar archivo" : "Subir archivo"} de ${doc.nombre}`}
                loading={uploadingDocId === doc.id}
                onClick={(e) => {
                  e.stopPropagation();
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
                {doc.archivo ? "Reemplazar archivo" : "Subir archivo"}
              </Button>
            )}
            {puedeMarcarNoAplica && (
              <Hint label={esNoAplica ? "Volver a marcar como pendiente" : "Marcar como no aplica para este embarque"}>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-9"
                  loading={togglingNoAplicaDocId === doc.id}
                  aria-label={`${esNoAplica ? "Marcar pendiente" : "No aplica"} · ${doc.nombre}`}
                  onClick={(e) => { e.stopPropagation(); onToggleNoAplica!(doc); }}
                >
                  {togglingNoAplicaDocId !== doc.id && (
                    esNoAplica
                      ? <RotateCcw className="h-3.5 w-3.5 mr-1" />
                      : <Ban className="h-3.5 w-3.5 mr-1" />
                  )}
                  {esNoAplica ? "Marcar pendiente" : "No aplica"}
                </Button>
              </Hint>
            )}
            {doc.archivo && (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  className="min-h-9"
                  loading={downloadingDocId === doc.id}
                  aria-label={`Descargar ${doc.nombre}`}
                  onClick={(e) => { e.stopPropagation(); onDownload(doc.archivo!, doc.id); }}
                >
                  {downloadingDocId !== doc.id && <Download className="h-4 w-4 mr-1" />}
                  Descargar
                </Button>
                {canEdit && onRequestRechazo && (
                  <Hint label="Rechazar: se quita el archivo y se avisa a quien abrió el embarque">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="min-h-9 text-warning hover:text-warning hover:bg-warning/10"
                      loading={rechazandoDocId === doc.id}
                      aria-label={`Rechazar ${doc.nombre}`}
                      onClick={(e) => { e.stopPropagation(); onRequestRechazo(doc); }}
                    >
                      {rechazandoDocId !== doc.id && <XCircle className="h-4 w-4 mr-1" />}
                      Rechazar
                    </Button>
                  </Hint>
                )}
                {canEdit && onDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-h-9 text-destructive hover:text-destructive hover:bg-destructive/10"
                    loading={deletingDocId === doc.id}
                    aria-label={`Eliminar ${doc.nombre}`}
                    onClick={(e) => { e.stopPropagation(); onRequestDelete(doc); }}
                  >
                    {deletingDocId !== doc.id && <Trash2 className="h-4 w-4 mr-1" />}
                    Eliminar
                  </Button>
                )}
              </>
            )}
          </div>
        );
      },
    },
  ]), [canEdit, uploadingDocId, downloadingDocId, deletingDocId, togglingNoAplicaDocId, onUpload, onDownload, onDelete, onToggleNoAplica, onRequestDelete, rechazandoDocId, onRequestRechazo]);
}
