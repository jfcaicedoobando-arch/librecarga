import { puedeExportarEerr, sinMovimientosEerr } from "../domain/valuacion";
import { avisoNcProveedorSinBase } from "@/lib/financial/baseNcProveedor";
import { Calendar, Download, FileText, Info } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { PageHeader } from "@/components/shared/PageHeader";
import { FreshnessBadge } from "@/components/shared/FreshnessBadge";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useEstadoResultados } from "@/features/profit/hooks/useEstadoResultados";
import {
  EstadoResultadosTable,
} from "@/features/profit/components/EstadoResultadosTable";
import {
  ESTADO_RESULTADOS_CSV_HEADERS,
  buildEstadoResultadosCsvRows,
} from "@/features/profit/components/EstadoResultadosTable.helpers";
import { exportToCsv } from "@/generators/exportCsv";
import { descargarPdf } from "@/pdf/render/descargarPdf";
// P12: ReporteEERRDocument se carga dinámicamente en el handler.
import { PageContainer } from "@/components/shared/PageContainer";
import { slugifyOrg } from "@/lib/filenames";
import { cargarEmisorReporte } from "@/pdf/emisor";
import { captureAuthOperationScope } from "@/lib/auth/authOperationScope";
import { FuenteEerrToggle } from "@/features/profit/components/FuenteEerrToggle";
import { ProfitSubNav } from "@/features/profit/components/ProfitSubNav";
import { PeriodoMensualToolbar } from "@/features/profit/components/PeriodoMensualToolbar";
import { usePdfExport } from "@/hooks/shared";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { NotaCreditoSinDesgloseError } from "@/lib/financial/baseNotaCredito";
// EC-10: el EERR devengado valúa filas sin embarque con `tcFallbackDof`
// (estadoResultadosTc), que puede caer al TC de respaldo 17.25/18.5.
import { TipoCambioFallbackBanner } from "@/features/catalogos";

const COPY_POR_FUENTE = {
  facturas: {
    descripcion: "P&G mensual por modo de transporte basado en facturas de clientes y proveedores",
    sinDatos: "Sin movimientos devengados en",
  },
  embarques: {
    descripcion: "P&G mensual por modo de transporte basado en ETA del embarque",
    sinDatos: "Sin embarques con ETA en",
  },
};

function AvisoProveedor({ notas }: { notas?: string[] }) {
  if (!notas?.length) return null;
  return <p role="status" className="text-sm text-warning">{avisoNcProveedorSinBase(notas.length)}</p>;
}

export default function ProfitEstadoResultados() {
  const c = useEstadoResultados();
  const copy = COPY_POR_FUENTE[c.fuente];
  const data = c.isError ? undefined : c.data;
  const { isExporting: exportandoPdf, run: runPdfExport } = usePdfExport({
    successTitle: "Reporte PDF descargado",
    method: "PROFIT_ESTADO_RESULTADOS_EXPORT_PDF",
  });

  const handleExport = () => {
    if (!puedeExportarEerr(data)) return;
    exportToCsv(
      `estado-resultados-${c.mesActual.key}.csv`,
      ESTADO_RESULTADOS_CSV_HEADERS,
      buildEstadoResultadosCsvRows(data),
    );
  };

  const handleExportPdf = () => {
    if (!puedeExportarEerr(data)) return;
    void runPdfExport(async () => {
      const scope = captureAuthOperationScope();
      const [emisor, { ReporteEERRDocument }] = await Promise.all([
        cargarEmisorReporte(c.organizationId),
        import("@/pdf/documents/ReporteEERRDocument"),
      ]);
      scope.assertCurrent();
      await descargarPdf(
        <ReporteEERRDocument periodo={c.mesActual.key} fuente={c.fuente} data={data} emisor={emisor} />,
        `${emisor ? slugifyOrg(emisor.organizacionNombre || emisor.razonSocial) + "_" : ""}Reporte_EERR_${c.mesActual.key}.pdf`,
      );
    });
  };


  const sinDatos = !c.isLoading && sinMovimientosEerr(data);
  const exportacionBloqueada = !puedeExportarEerr(data) || sinDatos;

  return (
    <PageContainer>
      <PageHeader
        title="Estado de resultados"
        description={copy.descripcion}
        tabs={<ProfitSubNav />}
      />

      <TipoCambioFallbackBanner />


      <Card>
        <CardContent className="p-4 flex flex-wrap items-center gap-3">
          <PeriodoMensualToolbar
            mesActual={c.mesActual}
            mesesDisponibles={c.mesesDisponibles}
            onChange={c.setMesKey}
            onPrev={c.irMesAnterior}
            onNext={c.irMesSiguiente}
            puedeIrAtras={c.puedeIrAtras}
            puedeIrAdelante={c.puedeIrAdelante}
          />
          <FuenteEerrToggle fuente={c.fuente} onFuenteChange={c.setFuente} />
          <div className="flex-1" />
          <FreshnessBadge updatedAt={c.dataUpdatedAt} onRefresh={() => void c.refetch()} isFetching={c.isFetching} />
          <Button variant="outline" onClick={handleExport} disabled={exportacionBloqueada}>
            <Download className="h-4 w-4 mr-2" /> Exportar CSV
          </Button>
          <Button loading={exportandoPdf} variant="outline" onClick={handleExportPdf} disabled={exportacionBloqueada || exportandoPdf}>
            <FileText className="h-4 w-4 mr-2" />
            {exportandoPdf ? "Generando…" : "PDF"}
          </Button>
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground flex items-center gap-1.5 px-1">
        <Info className="h-3 w-3" />
        {c.fuente === "facturas"
          ? "Fuente devengada: facturas emitidas (CxC) por fecha de timbrado en México, o de emisión si no hay timbrado válido, menos NC aplicadas por fecha de emisión; contra facturas de proveedor (CxP) por fecha de emisión y sus NC por fecha del documento."
          : "Fuente operativa: ventas facturadas netas de NC aplicadas contra conceptos de costo, por ETA del embarque en el mes. Excluye Cancelados y Multimodal."}
        {" "}Montos en MXN sin IVA.

      </p>

      <AvisoProveedor notas={data?.notas_proveedor_sin_base} />
      <Card>
        <CardContent className="p-0">
          {c.isError ? (
            <ErrorState className="m-4" description={c.error instanceof NotaCreditoSinDesgloseError ? c.error.message : undefined} onRetry={() => void c.refetch()} />
          ) : c.isLoading ? (
            <div className="p-6"><ListSkeleton rows={4} /></div>
          ) : sinDatos || !data ? (
            <EmptyStateInline
              icon={Calendar}
              message={`${copy.sinDatos} ${c.mesActual.label}`}
              hint="Selecciona otro mes."
            />
          ) : (
            <EstadoResultadosTable data={data} />
          )}
        </CardContent>
      </Card>
    </PageContainer>
  );
}
