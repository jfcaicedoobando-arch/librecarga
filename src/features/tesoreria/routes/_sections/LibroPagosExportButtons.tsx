/**
 * Botones de descarga (CSV / PDF) del libro maestro de pagos.
 */
import { ExportCsvPdfButtons, type AlcanceExportacion } from "@/components/shared/ExportCsvPdfButtons";
import { descargarBlob } from "@/lib/downloadBlob";
import { notifyError, notifySuccess } from "@/lib/ui/appFeedback";
import {
  filasLibroPagosExport,
  describirFiltrosLibroPagos,
  libroPagosACsv,
  nombreArchivoLibroPagos,
  resumenLibroPagos, resumenOrigen,
} from "@/features/tesoreria/services/libroPagosExport";
import type { FiltrosLibroPagos, PagoLibro, TotalesLibroPagos } from "@/features/tesoreria/domain/libroPagos";
import type { RangoFechas } from "@/features/tesoreria/domain/estadoCuenta";
import { cargarEmisorReporte } from "@/pdf/emisor";

interface Props {
  pagos: PagoLibro[];
  rango: RangoFechas;
  totales: TotalesLibroPagos;
  organizationId: string | null;
  filtros: FiltrosLibroPagos;
  totalPeriodo: number;
  cuentaActiva?: string;
}

export function LibroPagosExportButtons({ pagos, rango, totales, organizationId, filtros, totalPeriodo, cuentaActiva }: Props) {
  const sinDatos = pagos.length === 0;
  const filas = filasLibroPagosExport(pagos);

  const descargarCsv = () => {
    try {
      const csv = libroPagosACsv(filas);
      const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8;" });
      descargarBlob(blob, nombreArchivoLibroPagos(rango.desde, rango.hasta, "csv"));
      notifySuccess(undefined, { title: "Libro de pagos descargado en CSV" });
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo generar el CSV",
        error,
        method: "LIBRO_PAGOS_CSV",
      });
    }
  };

  const descargarPdfPagos = async (scope: AlcanceExportacion) => {
    try {
      const [{ descargarPdf }, { LibroPagosDocument }, emisor] = await Promise.all([
        import("@/pdf/render/descargarPdf"),
        import("@/pdf/documents/LibroPagosDocument"),
        cargarEmisorReporte(organizationId),
      ]);
      scope.assertCurrent();
      await descargarPdf(
        <LibroPagosDocument
          resumen={{ ...resumenLibroPagos(rango.desde, rango.hasta, totales), origen: resumenOrigen(pagos) }}
          filas={filas}
          emisor={emisor}
          alcance={{ totalPeriodo, filtros: describirFiltrosLibroPagos(filtros, cuentaActiva) }}
        />,
        nombreArchivoLibroPagos(rango.desde, rango.hasta, "pdf"),
      );
      notifySuccess(undefined, { title: "Libro de pagos descargado en PDF" });
    } catch (error) {
      notifyError(undefined, {
        title: "No se pudo generar el PDF",
        error,
        method: "LIBRO_PAGOS_PDF",
      });
    }
  };

  return (
    <div className="flex items-center gap-2">
      <ExportCsvPdfButtons
        sinDatos={sinDatos}
        mensajeSinDatos="No hay pagos para exportar"
        mostrarAyuda={false}
        onCsv={descargarCsv}
        onPdf={descargarPdfPagos}
      />
    </div>
  );
}
