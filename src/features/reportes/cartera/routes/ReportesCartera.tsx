/**
 * Reportes › Cartera y antigüedad (CxC + CxP).
 *
 * Reporte contable con fecha de corte: cubetas de antigüedad, saldo en su
 * moneda y doble valuación en pesos (TC histórico de la factura y TC DOF del
 * corte), exportable a CSV y PDF.
 */
import { useMemo, useState } from "react";
import { FileSpreadsheet, FileText, LayoutList } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import SearchInput from "@/components/shared/SearchInput";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { formatDate } from "@/lib/formatters";
import { useDocumentTitle } from "@/hooks/shared";
import { useDiaNegocio } from "@/hooks/shared/useDiaNegocio";
import { leyendaTcCorte } from "@/features/reportes/cartera/domain/agingCartera";
import { LEYENDA_VALUACION_EUR } from "@/features/reportes/cartera/domain/carteraLeyendas";
import { useCarteraAging } from "@/features/reportes/cartera/hooks/useCarteraAging";
import { CarteraBloque } from "@/features/reportes/cartera/components/CarteraBloque";
import { descargarCarteraCsv } from "@/features/reportes/cartera/hooks/carteraDescargas";
import { useCarteraPdfExport } from "@/features/reportes/cartera/hooks/useCarteraPdfExport";
import { CarteraCxcHistorica } from "@/features/reportes/cartera/components/CarteraCxcHistorica";

export default function ReportesCartera() {
  useDocumentTitle("Cartera y antigüedad");
  const [vista, setVista] = useState<"actual" | "historica">("actual");
  const fechaCorte = useDiaNegocio();
  const [busqueda, setBusqueda] = useState("");
  const busquedaActiva = Boolean(busqueda.trim());

  const { dataScope, tc, tcLoading, tcError, cxc, cxp, isLoading, isError, truncada, refetch } = useCarteraAging(fechaCorte, busqueda);
  const bloques = useMemo(() => [cxc, cxp], [cxc, cxp]);
  const leyenda = tcLoading ? "Consultando TC DOF…"
    : tcError ? "No se pudo consultar el TC DOF. Reintenta para generar el reporte."
    : leyendaTcCorte(tc);
  const sinDatos = cxc.filas.length === 0 && cxp.filas.length === 0;
  const puedeExportar = !!dataScope && !sinDatos && !isLoading && !isError;

  const { generandoPdf, exportarPdf } = useCarteraPdfExport({
    fechaCorte, leyenda, bloques, dataScope, puedeExportar, busqueda,
  });

  const actions = vista === "actual" ? (
    <div className="flex flex-wrap items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        onClick={() => { if (puedeExportar && dataScope) descargarCarteraCsv(fechaCorte, bloques, dataScope, busqueda); }}
        disabled={!puedeExportar}
      >
        <FileSpreadsheet className="mr-2 size-4" aria-hidden /> Exportar CSV
      </Button>
      <Button
        variant="outline"
        size="sm"
        onClick={() => void exportarPdf()}
        disabled={!puedeExportar || generandoPdf}
        loading={generandoPdf}
      >
        {!generandoPdf && <FileText className="mr-2 size-4" aria-hidden />}
        {generandoPdf ? "Generando…" : "Exportar PDF"}
      </Button>
    </div>
  ) : undefined;

  return (
    <PageContainer>
      <PageHeader
        icon={<LayoutList className="h-6 w-6 text-accent" />}
        title="Cartera y antigüedad"
        description={
          vista === "historica"
            ? "Cortes certificados de cuentas por cobrar."
            : "Saldos por cobrar y por pagar con antigüedad y valuación en pesos para uso contable."
        }
        actions={actions}
      />

      <Tabs value={vista} onValueChange={(v) => setVista(v as "actual" | "historica")}>
        <TabsList variant="vista">
          <TabsTrigger variant="vista" value="actual">Cartera al día</TabsTrigger>
          <TabsTrigger variant="vista" value="historica">Cortes mensuales de CxC</TabsTrigger>
        </TabsList>

        <TabsContent value="actual" className="space-y-4">
          {truncada && (
            <p role="alert" className="text-body text-destructive">
              La consulta alcanzó el límite de registros. Ocultamos los saldos y desactivamos las exportaciones
              para evitar cifras parciales. Puedes consultar un corte mensual certificado de CxC.
            </p>
          )}
          <Card>
            <CardContent className="flex flex-wrap items-end gap-4 p-4">
              <div className="space-y-1">
                <p className="text-body font-medium">Corte al {formatDate(fechaCorte)}</p>
                <p className="text-body-sm text-muted-foreground">Los saldos provienen de la cartera vigente al día de hoy.</p>
              </div>
              <div className="min-w-[220px] flex-1 space-y-1">
                <Label htmlFor="cartera-buscar">Cliente, proveedor, folio o expediente</Label>
                <SearchInput
                  id="cartera-buscar"
                  value={busqueda}
                  onChange={setBusqueda}
                  placeholder="Buscar…"
                  aria-describedby={busquedaActiva ? "cartera-alcance-busqueda" : undefined}
                />
                {busquedaActiva && (
                  <div className="flex flex-wrap items-center gap-2">
                    <p id="cartera-alcance-busqueda" role="status" className="text-body-sm text-muted-foreground">
                      Saldos de coincidencias. PDF y CSV usan esta misma búsqueda.
                    </p>
                    <Button variant="link" size="sm" onClick={() => setBusqueda("")}>Limpiar búsqueda</Button>
                  </div>
                )}
              </div>
              <p className="text-label text-muted-foreground">
                {leyenda} {LEYENDA_VALUACION_EUR}
              </p>
            </CardContent>
          </Card>

          <CarteraBloque
            titulo="Cuentas por cobrar"
            etiquetaContraparte="Cliente"
            naturaleza="cxc"
            filas={cxc.filas}
            buckets={cxc.buckets}
            total={cxc.total}
            busquedaActiva={busquedaActiva}
            isLoading={isLoading}
            isError={isError}
            onRetry={refetch}
          />

          <CarteraBloque
            titulo="Cuentas por pagar"
            etiquetaContraparte="Proveedor"
            naturaleza="cxp"
            filas={cxp.filas}
            buckets={cxp.buckets}
            total={cxp.total}
            busquedaActiva={busquedaActiva}
            isLoading={isLoading}
            isError={isError}
            onRetry={refetch}
          />
        </TabsContent>

        <TabsContent value="historica" className="space-y-4">
          <CarteraCxcHistorica />
        </TabsContent>
      </Tabs>
    </PageContainer>
  );
}
