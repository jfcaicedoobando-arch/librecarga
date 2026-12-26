/**
 * Botones de descarga (CSV / PDF) de la bitácora de tesorería (v13.397.0).
 * Exporta exactamente los movimientos visibles con los filtros aplicados.
 */
import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { cargarEmisorEntidad } from "@/pdf/emisor";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import {
  bitacoraExportACsv,
  nombreArchivoBitacora,
  type FilaBitacoraExport,
} from "@/features/cxp/services/bitacoraTesoreriaExport";

interface Props {
  facturaId: string;
  filas: FilaBitacoraExport[];
  folio: string;
  proveedor?: string;
  filtrosAplicados?: string;
}

export function BitacoraTesoreriaExportButtons({
  filas, folio, proveedor, filtrosAplicados, facturaId,
}: Props) {
  const [generandoPdf, setGenerandoPdf] = useState(false);
  const sinDatos = filas.length === 0;

  const descargarCsv = () => {
    try {
      const csv = bitacoraExportACsv(filas);
      // BOM para que Excel en Windows reconozca los acentos.
      const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
      descargarBlob(blob, nombreArchivoBitacora(folio, "csv"));
      notifySuccess(undefined, { title: "Bitácora descargada en CSV" });
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo generar el CSV",
        error,
        method: "BITACORA_TESORERIA_CSV",
      });
    }
  };

  const descargarPdfBitacora = async () => {
    const scope = captureAuthOperationScope();
    setGenerandoPdf(true);
    try {
      const [{ descargarPdf }, { BitacoraTesoreriaDocument }, emisor] = await Promise.all([
        import("@/pdf/render/descargarPdf"),
        import("@/pdf/documents/BitacoraTesoreriaDocument"),
        cargarEmisorEntidad("proveedor_facturas", facturaId),
      ]);
      scope.assertCurrent();
      await descargarPdf(
        <BitacoraTesoreriaDocument
          folio={folio}
          emisor={emisor}
          proveedor={proveedor}
          filtrosAplicados={filtrosAplicados}
          filas={filas}
        />,
        nombreArchivoBitacora(folio, "pdf"),
      );
      notifySuccess(undefined, { title: "Bitácora descargada en PDF" });
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo generar el PDF",
        error,
        method: "BITACORA_TESORERIA_PDF",
      });
    } finally {
      setGenerandoPdf(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Hint label={sinDatos ? "No hay movimientos para exportar" : "Descargar CSV"}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={descargarCsv}
            disabled={sinDatos}
          >
            <FileSpreadsheet className="size-4" aria-hidden />
            CSV
          </Button>
        </span>
      </Hint>
      <Hint label={sinDatos ? "No hay movimientos para exportar" : "Exportar PDF"}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={descargarPdfBitacora}
            disabled={sinDatos}
            loading={generandoPdf}
          >
            <FileText className="size-4" aria-hidden />
            {generandoPdf ? "Generando…" : "Exportar PDF"}
          </Button>
        </span>
      </Hint>
    </div>
  );
}
