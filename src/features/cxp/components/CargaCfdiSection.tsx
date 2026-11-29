/**
 * Panel de carga del documento para el modal de captura CxP.
 * v13.422.0 — El selector de origen se movió a `OrigenDocumentoPicker` (banda
 * de ancho completo); aquí sólo vive el panel del modo elegido.
 */
import { useId, useRef } from "react";
import { FileText, CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CfdiParsedResponse } from "@/features/cxp/services";
import { useCargaCfdi } from "@/features/cxp/hooks/useCargaCfdi";
import { AccessibleFileDropzone } from "./AccessibleFileDropzone";
import { CargaPdfIaSection } from "./CargaPdfIaSection";
import type { CargaMode } from "./OrigenDocumentoPicker";

export type { CargaMode } from "./OrigenDocumentoPicker";

interface Props {
  mode: CargaMode;
  categorias: { id: string; nombre: string }[];
  onParsed: (data: CfdiParsedResponse, files: { xml: File; pdf: File | null }) => void;
  onPdfIaParsed: (data: CfdiParsedResponse, files: { pdf: File }) => void;
  cfdiReady: boolean;
  pdfIaReady: boolean;
}

export function CargaCfdiSection({
  mode, categorias, onParsed, onPdfIaParsed, cfdiReady, pdfIaReady,
}: Props) {
  const { xml, pdf, loading, setXml, setPdf, reset, handleXml, procesar } = useCargaCfdi({
    categorias, onParsed,
  });
  const pdfInputRef = useRef<HTMLInputElement>(null);
  const pdfHintId = useId();

  if (mode === "manual") return null;

  return (
    <div className="rounded-lg border bg-muted/30">
      {mode === "cfdi" && (
        <div className="p-4 space-y-3" aria-busy={loading || undefined}>
          {cfdiReady && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-md bg-success/10 border border-success/30 px-3 py-2 text-body text-success"
            >
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              CFDI cargado. Los campos del formulario fueron prellenados — puedes editarlos.
            </div>
          )}

          <AccessibleFileDropzone
            file={xml}
            onFile={(f) => (f ? handleXml(f) : setXml(null))}
            accept=".xml,text/xml,application/xml"
            selectLabel="Cargar archivo XML del CFDI"
            clearLabel="Quitar XML"
            prompt={<>Arrastra el <strong>XML del CFDI</strong> o haz clic para seleccionar</>}
            helpText="Máximo 2 MB · CFDI 4.0"
            disabled={loading}
            busy={loading}
          />

          <div className="flex items-center gap-2">
            <input
              ref={pdfInputRef}
              type="file"
              accept="application/pdf"
              tabIndex={-1}
              aria-hidden="true"
              className="sr-only"
              onChange={(e) => setPdf(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading}
              aria-describedby={pdfHintId}
              onClick={() => pdfInputRef.current?.click()}
            >
              <FileText className="h-4 w-4 mr-1.5" aria-hidden="true" />
              {pdf ? `PDF: ${pdf.name}` : "Adjuntar PDF (opcional)"}
            </Button>
            <span id={pdfHintId} className="sr-only">Archivo PDF de respaldo opcional</span>
            {pdf && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={loading}
                aria-label="Quitar PDF"
                onClick={() => setPdf(null)}
                className="h-7 w-7 text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            )}
          </div>

          <div className="flex justify-end gap-2">
            {(xml || pdf) && (
              <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={loading}>
                Limpiar
              </Button>
            )}
            <Button type="button" size="sm" onClick={procesar} disabled={!xml} loading={loading}>
              {loading ? "Procesando…" : "Procesar XML"}
            </Button>
          </div>
        </div>
      )}

      {mode === "pdf_ia" && (
        <CargaPdfIaSection
          categorias={categorias}
          onParsed={onPdfIaParsed}
          pdfReady={pdfIaReady}
        />
      )}
    </div>
  );
}
