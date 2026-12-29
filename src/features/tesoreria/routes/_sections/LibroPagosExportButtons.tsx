/**
 * Botones de descarga (CSV / PDF) del libro maestro de pagos.
 */
import { useState } from "react";
import { FileSpreadsheet, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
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
import type { RangoPagos } from "@/features/tesoreria/domain/libroPagosRangos";
import { cargarEmisorReporte } from "@/pdf/emisor";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";

interface Props {
  pagos: PagoLibro[];
  rango: RangoPagos;
  totales: TotalesLibroPagos;
  organizationId: string | null;
  filtros: FiltrosLibroPagos;
  totalPeriodo: number;
  cuentaActiva?: string;
}

export function LibroPagosExportButtons({ pagos, rango, totales, organizationId, filtros, totalPeriodo, cuentaActiva }: Props) {
  const [generandoPdf, setGenerandoPdf] = useState(false);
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

  const descargarPdfPagos = async () => {
    const scope = captureAuthOperationScope();
    setGenerandoPdf(true);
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
    } finally {
      setGenerandoPdf(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Hint label={sinDatos ? "No hay pagos para exportar" : undefined}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button
            type="button" variant="outline" size="sm"
            onClick={descargarCsv} disabled={sinDatos}
          >
            <FileSpreadsheet className="size-4" aria-hidden />
            CSV
          </Button>
        </span>
      </Hint>
      <Hint label={sinDatos ? "No hay pagos para exportar" : undefined}>
        <span className="inline-flex" tabIndex={sinDatos ? 0 : undefined}>
          <Button
            type="button" variant="outline" size="sm"
            onClick={descargarPdfPagos} disabled={sinDatos} loading={generandoPdf}
          >
            <FileText className="size-4" aria-hidden />
            {generandoPdf ? "Generando…" : "Exportar PDF"}
          </Button>
        </span>
      </Hint>
    </div>
  );
}
