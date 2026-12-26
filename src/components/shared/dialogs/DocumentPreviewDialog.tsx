/**
 * `<DocumentPreviewDialog />` — visor genérico de documentos (PDF/imagen)
 * sobre `Dialog` base.
 *
 * Recibe `url` (blob o remota); las descargas explícitas se manejan afuera
 * vía `descargarBlob`.
 */
import { Download, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { dialogSize } from "@/components/shared/utils/dialogTokens";
import { cn } from "@/lib/utils";
import { PdfObjectViewer } from "@/components/shared/PdfObjectViewer";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { FileText } from "lucide-react";

export interface DocumentPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** URL del PDF/imagen a mostrar. */
  url: string | null;
  /** MIME type opcional (útil para URLs `blob:` sin extensión). */
  mimeType?: string | null;
  /** Tipo de visor explícito opcional ("image" | "pdf"). */
  mediaType?: "image" | "pdf";
  /** Handler opcional de descarga; si se omite se muestra el botón "Cerrar" solo. */
  onDownload?: () => void;
  downloadLabel?: string;
  className?: string;
}

function isImagePreview(
  url: string,
  mimeType?: string | null,
  mediaType?: "image" | "pdf",
): boolean {
  if (mediaType === "image") return true;
  if (mediaType === "pdf") return false;
  if (mimeType) {
    const lower = mimeType.toLowerCase();
    if (lower.startsWith("image/")) return true;
    if (lower === "application/pdf") return false;
  }
  return /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(url);
}

export function DocumentPreviewDialog({
  open,
  onOpenChange,
  title,
  url,
  mimeType,
  mediaType,
  onDownload,
  downloadLabel = "Descargar",
  className,
}: DocumentPreviewDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(dialogSize.xl, "max-h-[90dvh] flex flex-col gap-0 p-0", className)}
      >
        <DialogHeader className="px-4 sm:px-6 pt-6 pb-3 border-b">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="sr-only">
            Vista previa del documento: {title}
          </DialogDescription>
        </DialogHeader>
        <div className="flex-1 min-h-0 overflow-auto overscroll-contain bg-muted/30">
          {url ? (
            isImagePreview(url, mimeType, mediaType) ? (
              <img
                src={url}
                alt={title}
                width={1200}
                height={900}
                className="mx-auto h-auto w-auto max-h-full max-w-full object-contain"
              />
            ) : (
              <PdfObjectViewer url={url} title={title} className="h-[70dvh] w-full" />
            )
          ) : (
            <div className="flex h-full items-center justify-center p-8">
              <EmptyStateInline icon={FileText} message="No hay documento para previsualizar." />
            </div>
          )}
        </div>
        <DialogFooter className="px-4 sm:px-6 pt-3 pb-[max(env(safe-area-inset-bottom),0.75rem)] border-t gap-2 sm:justify-between">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            <X className="mr-2 size-4" aria-hidden /> Cerrar
          </Button>
          {onDownload ? (
            <Button onClick={onDownload}>
              <Download className="mr-2 size-4" aria-hidden />
              {downloadLabel}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
