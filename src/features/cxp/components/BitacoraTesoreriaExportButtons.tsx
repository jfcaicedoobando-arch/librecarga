/**
 * Botones de descarga (CSV / PDF) de la bitácora de tesorería (v13.397.0).
 * Exporta exactamente los movimientos visibles con los filtros aplicados.
 */
import { ExportCsvPdfButtons, type AlcanceExportacion } from "@/components/shared/ExportCsvPdfButtons";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import { cargarEmisorEntidad } from "@/pdf/emisor";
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

  const descargarPdfBitacora = async (scope: AlcanceExportacion) => {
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
    }
  };

  return (
    <div className="flex items-center gap-2">
      <ExportCsvPdfButtons
        sinDatos={sinDatos}
        mensajeSinDatos="No hay movimientos para exportar"
        onCsv={descargarCsv}
        onPdf={descargarPdfBitacora}
      />
    </div>
  );
}
