/**
 * Ola 3 — Pestaña "Documentos" del detalle de proveedor: expediente fiscal y
 * legal (CSF, opinión de cumplimiento, comprobante bancario, contratos) con
 * control de vigencia, descarga con liga firmada y borrado lógico.
 */
import { useMemo, useState } from "react";
import { Download, FilePlus2, FolderOpen, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/formatters";
import { estadoVigencia, formatTamano } from "@/features/expediente/domain/expediente";
import { notifyError } from "@/lib/ui/appFeedback";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CardSkeleton } from "@/components/shared/skeletons";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import EmptyState from "@/components/empty/EmptyState";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import {
  calcularExpediente,
  type DocumentoProveedor,
  type TipoDocumentoProveedor,
} from "@/features/proveedor/domain/documentosProveedor";
import {
  useProveedorDocumentos,
  useEliminarDocumentoProveedor,
} from "@/features/proveedor/hooks/useProveedorDocumentos";
import { urlDocumentoProveedor } from "@/features/proveedor/services/proveedorDocumentos";
import { ProveedorExpedienteCard } from "./ProveedorExpedienteCard";
import { SubirDocumentoProveedorDialog } from "./SubirDocumentoProveedorDialog";
import { documentosProveedorColumns } from "./proveedorDocumentosColumns";

interface Props {
  proveedorId: string;
  organizationId: string;
  esNacional: boolean;
  canEdit: boolean;
}

export function ProveedorDocumentosTab({
  proveedorId, organizationId, esNacional, canEdit,
}: Props) {
  const { data, isLoading, isError, error, refetch, isFetching } =
    useProveedorDocumentos(proveedorId);
  const eliminar = useEliminarDocumentoProveedor(proveedorId);
  const [subirOpen, setSubirOpen] = useState(false);
  const [tipoSugerido, setTipoSugerido] = useState<TipoDocumentoProveedor | undefined>();
  const [porBorrar, setPorBorrar] = useState<DocumentoProveedor | null>(null);

  const documentos = useMemo(() => data ?? [], [data]);
  const resumen = useMemo(
    () => calcularExpediente(documentos, esNacional),
    [documentos, esNacional],
  );

  const abrirSubida = (tipo?: TipoDocumentoProveedor) => {
    setTipoSugerido(tipo);
    setSubirOpen(true);
  };

  const descargar = async (doc: DocumentoProveedor) => {
    try {
      const url = await urlDocumentoProveedor(doc.archivo);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      notifyError(undefined, {
        title: "No se pudo generar la liga de descarga",
        description: "Vuelve a intentarlo; si persiste, el archivo pudo haberse movido.",
        error: e,
        method: "DOWNLOAD_PROVEEDOR_DOCUMENTO",
      });
    }
  };

  const cols: ColumnDef<DocumentoProveedor, unknown>[] = defineColumns<DocumentoProveedor>(
    documentosProveedorColumns<DocumentoProveedor>({
      onDescargar: (d) => void descargar(d),
      onEliminar: canEdit ? (d) => setPorBorrar(d) : undefined,
    }),
  );

  if (isLoading) return <CardSkeleton />;

  // Un error de carga NO debe verse como "expediente vacío": el usuario tiene
  // que saber que falló la consulta y poder reintentar.
  if (isError) {
    return (
      <ErrorStateInline
        title="No pudimos cargar el expediente del proveedor"
        message={error instanceof Error ? error.message : "Error desconocido"}
        onRetry={() => void refetch()}
        retrying={isFetching}
      />
    );
  }

  return (
    <div className="space-y-4">
      <ProveedorExpedienteCard
        resumen={resumen}
        onAgregar={canEdit ? abrirSubida : undefined}
      />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
          <CardTitle>
            Documentos
            <span className="ml-2 font-normal text-muted-foreground tabular-nums">
              {documentos.length}
            </span>
          </CardTitle>
          {canEdit && (
            <Button size="sm" onClick={() => abrirSubida()}>
              <FilePlus2 className="mr-2 h-4 w-4" /> Agregar documento
            </Button>
          )}
        </CardHeader>
        {documentos.length === 0 ? (
          <CardContent>
            <EmptyState
              icon={FolderOpen}
              title="Sin documentos en el expediente"
              description="Sube la constancia de situación fiscal, la opinión de cumplimiento y el comprobante de datos bancarios para dejar el expediente completo."
            />
          </CardContent>
        ) : (
          <CardContent className="p-0 overflow-x-auto">
            <ResponsiveDataTable
              columns={cols}
              data={documentos}
              rowKey={(d) => d.id}
              density={TABLE_DENSITY.embebida}
              mobileCard={(d) => (
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <p className="text-body font-medium">{d.tipo}</p>
                    <p className="truncate text-body-sm text-muted-foreground">{d.nombre}</p>
                    <div className="flex flex-wrap items-center gap-2 text-label tabular-nums text-muted-foreground">
                      <Badge variant="outline">{estadoVigencia(d.fecha_vencimiento)}</Badge>
                      {d.fecha_vencimiento && <span>{formatDate(d.fecha_vencimiento)}</span>}
                      <span>{formatTamano(d.tamano_bytes)}</span>
                    </div>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    <Button variant="ghost" size="icon" aria-label={`Descargar ${d.nombre}`} onClick={() => void descargar(d)}>
                      <Download className="size-4" />
                    </Button>
                    {canEdit && (
                      <Button variant="ghost" size="icon" className="text-destructive" aria-label={`Eliminar ${d.nombre}`} onClick={() => setPorBorrar(d)}>
                        <Trash2 className="size-4" />
                      </Button>
                    )}
                  </div>
                </div>
              )}
            />
          </CardContent>
        )}
      </Card>

      {canEdit && (
        <SubirDocumentoProveedorDialog
          open={subirOpen}
          onOpenChange={setSubirOpen}
          proveedorId={proveedorId}
          organizationId={organizationId}
          tipoSugerido={tipoSugerido}
        />
      )}

      <DoubleConfirmDeleteDialog
        open={porBorrar !== null}
        onOpenChange={(v) => { if (!v) setPorBorrar(null); }}
        entityName={porBorrar?.nombre ?? ""}
        description="Se quitará este documento del expediente del proveedor y se borrará el archivo del almacenamiento."
        isPending={eliminar.isPending}
        onConfirm={() => {
          if (!porBorrar) return;
          eliminar.mutate(
            { id: porBorrar.id, archivo: porBorrar.archivo },
            { onSuccess: () => setPorBorrar(null) },
          );
        }}
      />
    </div>
  );
}
