/**
 * Sección de carga de XML CFDI para notas de crédito de proveedor.
 * Reutiliza useCargaCfdi y deja la lógica de parseo en el hook; esta sección
 * solo se encarga de presentar el dropzone y la advertencia de tipo de comprobante.
 */
import { useId, useRef } from "react";
import { FileText, CheckCircle2, X, AlertTriangle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { cn } from "@/lib/utils";
import type { CfdiParsedResponse } from "@/features/cxp/services";
import { useCargaCfdi } from "@/features/cxp/hooks/useCargaCfdi";
import { AccessibleFileDropzone } from "./AccessibleFileDropzone";

interface Props {
  parsed: CfdiParsedResponse | null;
  facturaId: string;
  onClear: () => void;
  onParsed: (data: CfdiParsedResponse, files: { xml: File; pdf: File | null }) => void | boolean;
}

const TIPO_LABEL: Record<string, string> = {
  I: "Ingreso (factura)",
  E: "Egreso (nota de crédito)",
  T: "Traslado",
  N: "Nómina",
  P: "Pago",
};

function TipoAlert({ parsed }: { parsed: CfdiParsedResponse | null }) {
  if (!parsed) return null;
  const tipo = parsed.cfdi.tipo_comprobante;
  const esNc = tipo === "E";
  return (
    <Alert variant={esNc ? "success" : "warning"} className="px-3 py-2" aria-live="polite">
      <div className={cn("flex items-center gap-2 text-body", esNc ? "text-success" : "text-warning")}>
        {esNc ? (
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
        )}
        <span>
          {esNc
            ? "CFDI detectado como nota de crédito. Los campos fueron prellenados."
            : `El CFDI es tipo "${TIPO_LABEL[tipo] || tipo}". Verifica que realmente sea una nota de crédito antes de guardar.`}
        </span>
      </div>
    </Alert>
  );
}

interface PdfPickerProps {
  pdf: File | null;
  onFile: (f: File | null) => void;
  disabled: boolean;
}

function PdfPicker({ pdf, onFile, disabled }: PdfPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hintId = useId();

  return (
    <div className="flex items-center gap-2">
      <input
        ref={inputRef}
        type="file"
        accept="application/pdf"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled}
        aria-describedby={hintId}
        onClick={() => inputRef.current?.click()}
      >
        <FileText className="h-4 w-4 mr-1.5" aria-hidden="true" />
        {pdf ? `PDF: ${pdf.name}` : "Adjuntar PDF (opcional)"}
      </Button>
      <span id={hintId} className="sr-only">Archivo PDF de respaldo opcional</span>
      {pdf && (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label="Quitar PDF"
          onClick={() => onFile(null)}
          className="h-7 w-7 text-muted-foreground hover:text-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      )}
    </div>
  );
}

export function CargaXmlNcSection({ parsed, onParsed, facturaId, onClear }: Props) {
  const { xml, pdf, loading, setPdf, reset, handleXml, procesar } = useCargaCfdi({
    categorias: [],
    facturaNcId: facturaId,
    onClear,
    onParsed: async (data, files) => onParsed(data, files),
  });

  return (
    <div className="space-y-3" aria-busy={loading || undefined}>
      <TipoAlert parsed={parsed} />
      <AccessibleFileDropzone
        file={xml}
        onFile={handleXml}
        accept=".xml,text/xml,application/xml"
        selectLabel="Seleccionar XML de la nota de crédito"
        clearLabel="Quitar XML"
        prompt={<>Arrastra el <strong>XML de la nota de crédito</strong> o haz clic para seleccionar</>}
        helpText="Máximo 2 MB · CFDI 4.0"
        disabled={loading}
        busy={loading}
        resetInputOnChange
      />
      <PdfPicker pdf={pdf} onFile={setPdf} disabled={loading} />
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
  );
}
