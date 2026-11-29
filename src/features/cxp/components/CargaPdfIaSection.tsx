/**
 * Sección de carga de PDF por IA para facturas de proveedores internacionales.
 * Espejo de `CargaCfdiSection` con dropzone PDF + botón "Procesar con IA".
 */
import { CheckCircle2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CfdiParsedResponse } from "@/features/cxp/services";
import { useCargaPdfIa } from "@/features/cxp/hooks/useCargaPdfIa";
import { AccessibleFileDropzone } from "./AccessibleFileDropzone";

interface Props {
  categorias: { id: string; nombre: string }[];
  onParsed: (data: CfdiParsedResponse, files: { pdf: File }) => void;
  pdfReady: boolean;
}

export function CargaPdfIaSection({ categorias, onParsed, pdfReady }: Props) {
  const { pdf, loading, setPdf, reset, handlePdf, procesar } = useCargaPdfIa({ categorias, onParsed });

  return (
    <div className="p-4 space-y-3" aria-busy={loading || undefined}>
      <div className="flex items-start gap-2 rounded-md bg-primary/5 border border-primary/20 px-3 py-2 text-body-sm text-muted-foreground">
        <Sparkles className="h-4 w-4 text-primary shrink-0 mt-0.5" aria-hidden="true" />
        <span>
          Sube el PDF de la factura del proveedor extranjero. La IA extraerá folio, fechas,
          moneda, subtotales y conceptos. <strong>Siempre revisa los campos antes de guardar.</strong>
        </span>
      </div>

      {pdfReady && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2 rounded-md bg-success/10 border border-success/30 px-3 py-2 text-body text-success"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          PDF procesado. Los campos del formulario fueron prellenados — revísalos y edítalos si es necesario.
        </div>
      )}

      <AccessibleFileDropzone
        file={pdf}
        onFile={(f) => (f ? handlePdf(f) : setPdf(null))}
        accept="application/pdf,.pdf"
        selectLabel="Seleccionar PDF de la factura"
        clearLabel="Quitar PDF"
        prompt={<>Arrastra el <strong>PDF de la factura</strong> o haz clic para seleccionar</>}
        helpText="Máximo 10 MB · La IA soporta inglés, chino, español y otros idiomas"
        disabled={loading}
        busy={loading}
      />

      <div className="flex justify-end gap-2">
        {pdf && (
          <Button type="button" variant="ghost" size="sm" onClick={reset} disabled={loading}>
            Limpiar
          </Button>
        )}
        <Button type="button" size="sm" onClick={procesar} disabled={!pdf || loading} loading={loading}>
          {!loading && <Sparkles className="h-4 w-4 mr-1.5" aria-hidden="true" />}
          {loading ? "Procesando con IA…" : "Procesar con IA"}
        </Button>
      </div>
    </div>
  );
}
