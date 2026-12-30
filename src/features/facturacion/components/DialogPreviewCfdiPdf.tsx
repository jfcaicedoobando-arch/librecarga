/**
 * DialogPreviewCfdiPdf — previsualiza el PDF de un CFDI (factura, NC o REP)
 * dentro del diálogo. Descarga los bytes vía el proxy `facturapi-descargar`
 * (mismo camino que `FacturaDownloadButton`) y los renderiza como Blob URL,
 * respetando la papelería configurada en FacturAPI.
 */
import { useEffect, useState } from "react";
import { Download, FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import {
  descargarCfdiFacturapi,
  fetchCfdiFacturapi,
} from "@/features/facturacion/services/descargarCfdiFacturapi";
import { notifyError } from "@/lib/ui/appFeedback";
import { crearUrlPdf } from "@/lib/pdf/blobPdfUrl";
import { VistaPreviaRep } from "./VistaPreviaRep";
import { PdfObjectViewer } from "@/components/shared/PdfObjectViewer";
import { AuthOperationChangedError, captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { mensajeDescargaCfdi } from "@/features/facturacion/domain/descargaCfdiError";

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** Se debe proveer exactamente uno. */
  facturaId?: string;
  pagoId?: string;
  uuidRep?: string;
  notaCreditoId?: string;
  /** Título del diálogo. Ej. "Nota de crédito A-25" */
  title: string;
  description?: string;
}

export function DialogPreviewCfdiPdf({
  open,
  onOpenChange,
  facturaId,
  pagoId,
  uuidRep,
  notaCreditoId,
  title,
  description,
}: Props) {
  const [pdf, setPdf] = useState<{ blob: Blob; url: string; pagoId?: string; uuidRep?: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!open) return;
    let revoked = false;
    const scope = captureAuthOperationScope();
    let currentUrl: string | null = null;
    setLoading(true);
    fetchCfdiFacturapi({ tipo: "pdf", facturaId, pagoId, uuidRep, notaCreditoId })
      .then(({ blob }) => {
        if (revoked || !scope.isCurrent()) return;
        currentUrl = crearUrlPdf(blob);
        setPdf({ blob, url: currentUrl, pagoId, uuidRep });
      })
      .catch((err) => {
        if (revoked || !scope.isCurrent() || err instanceof AuthOperationChangedError) return;
        notifyError(undefined, {
          title: "No se pudo previsualizar el PDF",
          description: mensajeDescargaCfdi(err),
          error: err,
          method: "DIALOG_PREVIEW_CFDI_PDF",
        });
        onOpenChange(false);
      })
      .finally(() => {
        if (!revoked && scope.isCurrent()) setLoading(false);
      });
    return () => {
      revoked = true;
      if (currentUrl) URL.revokeObjectURL(currentUrl);
      setPdf(null);
    };
  }, [open, facturaId, pagoId, uuidRep, notaCreditoId, onOpenChange]);

  const handleDescargar = async () => {
    const scope = captureAuthOperationScope();
    setDownloading(true);
    try {
      await descargarCfdiFacturapi({ tipo: "pdf", facturaId, pagoId, uuidRep, notaCreditoId });
    } catch (err) {
      if (!scope.isCurrent() || err instanceof AuthOperationChangedError) return;
      notifyError(undefined, {
        title: "No se pudo descargar el PDF",
        description: mensajeDescargaCfdi(err),
        error: err,
        method: "DIALOG_PREVIEW_CFDI_PDF_DOWNLOAD",
      });
    } finally {
      if (scope.isCurrent()) setDownloading(false);
    }
  };

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={loading || downloading}
      icon={FileText}
      title={title}
      description={description ?? "Vista previa del CFDI generado por FacturAPI."}
      size="4xl"
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={downloading}>
            Cerrar
          </Button>
          <Button onClick={handleDescargar} disabled={loading || downloading} loading={downloading}>
            {downloading ? "Descargando…" : (
              <>
                <Download className="size-4 mr-1" /> Descargar PDF
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="h-[70dvh] w-full rounded-md border bg-muted/20 overflow-hidden flex items-center justify-center">
        {loading || !pdf || pdf.pagoId !== pagoId || pdf.uuidRep !== uuidRep ? (
          <div className="flex items-center gap-2 text-body text-muted-foreground">
            <Loader2 className="size-4 animate-spin" /> Generando vista previa…
          </div>
        ) : pagoId ? (
          <VistaPreviaRep key={pdf.url} blob={pdf.blob} url={pdf.url} title={title} />
        ) : (
          <PdfObjectViewer url={pdf.url} title={title} />
        )}
      </div>
    </FormDialogShell>
  );
}
