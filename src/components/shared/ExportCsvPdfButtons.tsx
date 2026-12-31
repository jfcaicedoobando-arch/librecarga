import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

export type AlcanceExportacion = ReturnType<typeof captureAuthOperationScope>;

interface Props {
  sinDatos: boolean;
  mensajeSinDatos: string;
  mostrarAyuda?: boolean;
  onCsv: () => void;
  onPdf: (scope: AlcanceExportacion) => Promise<void>;
}

export function ExportCsvPdfButtons({ sinDatos, mensajeSinDatos, mostrarAyuda = true, onCsv, onPdf }: Props) {
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const descargarPdf = async () => {
    const scope = captureAuthOperationScope();
    setGenerandoPdf(true);
    try {
      await onPdf(scope);
    } finally {
      setGenerandoPdf(false);
    }
  };

  return (
    <>
      <Hint label={sinDatos ? mensajeSinDatos : mostrarAyuda ? "Descargar CSV" : undefined}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button type="button" variant="outline" size="sm" onClick={onCsv} disabled={sinDatos}>
            <FileSpreadsheet className="size-4" aria-hidden />
            CSV
          </Button>
        </span>
      </Hint>
      <Hint label={sinDatos ? mensajeSinDatos : mostrarAyuda ? "Exportar PDF" : undefined}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button type="button" variant="outline" size="sm" onClick={descargarPdf} disabled={sinDatos} loading={generandoPdf}>
            <FileText className="size-4" aria-hidden />
            {generandoPdf ? "Generando…" : "Exportar PDF"}
          </Button>
        </span>
      </Hint>
    </>
  );
}
