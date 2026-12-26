/**
 * /compras/reportes — Ola F. Analítica de gasto: top proveedores, evolución
 * mensual y distribución por moneda. Reutiliza el listado de facturas de
 * proveedor filtrado por fechas de emisión.
 *
 * P1-B: datos/estado/exportación viven en `useComprasReportesController`.
 */
import { useState } from "react";
import {
  AlertCircle, BarChart3, Download, TrendingUp, Banknote, Coins,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { TopProveedoresCard } from "./_sections/TopProveedoresCard";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  CartesianGrid, Legend,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { KpiCard } from "@/components/shared/KpiCard";
import { ChartSkeleton } from "@/components/shared/ChartSkeleton";
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { CHART, CHART_TICK, CHART_AXIS_STROKE, CHART_LEGEND_STYLE, CHART_BAR_RADIUS } from "@/lib/chartTokens";
import { formatCurrency } from "@/lib/formatters";
import { DatePickerMx } from "@/components/ui/date-picker-mx";
import { RANGO_DESDE_LABEL, RANGO_HASTA_LABEL } from "@/lib/ui/rangoFechasCopy";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { TipoCambioFallbackBanner } from "@/features/catalogos";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useComprasReportesController } from "../hooks/useComprasReportesController";

export default function ComprasReportes() {
  useDocumentTitle("Reportes de compras");
  const {
    desde, setDesde, hasta, setHasta, errorRango,
    isLoading, isError, refetch,
    numFacturas, totalMxn, totalUsd, totalEur,
    topProveedores, facturasSinTipoCambio, evolucion, handleExport,
  } = useComprasReportesController();

  const [desdeInvalida, setDesdeInvalida] = useState(false);
  const [hastaInvalida, setHastaInvalida] = useState(false);
  const fechaInvalida = desdeInvalida || hastaInvalida;

  return (
    <PageContainer>
      <PageHeader
        icon={<BarChart3 className="h-6 w-6 text-accent" />}
        title="Reportes de compras"
        description="Importe facturado bruto, sin IVA y antes de notas de crédito. Por proveedor y período de emisión de la factura."
        actions={
          <Button variant="outline" size="sm" onClick={handleExport} disabled={!!errorRango || fechaInvalida || isLoading || isError || topProveedores.length === 0}>
            <Download className="size-4 mr-1.5" /> Exportar CSV Top 10 proveedores
          </Button>
        }
      />

      <p className="text-body-sm text-muted-foreground">
        Incluye facturas no canceladas ni eliminadas, de cualquier estado de aprobación.
      </p>

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="rep-desde">{RANGO_DESDE_LABEL}</Label>
            <DatePickerMx id="rep-desde" value={desde} onChange={setDesde} calendarMax={hasta || undefined} onInvalidChange={setDesdeInvalida} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="rep-hasta">{RANGO_HASTA_LABEL}</Label>
            <DatePickerMx id="rep-hasta" value={hasta} onChange={setHasta} calendarMin={desde || undefined} onInvalidChange={setHastaInvalida} errorText={errorRango} />
          </div>
        </CardContent>
      </Card>

      {errorRango && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription>Corrige el rango de fechas para consultar el reporte.</AlertDescription>
        </Alert>
      )}

      {!errorRango && isError && (
        <ErrorState className="mb-4" onRetry={() => void refetch()} />
      )}

      {!errorRango && !isError && <>
      {/* EC-10: aviso cuando el T/C usado para los equivalentes es de respaldo. */}
      <TipoCambioFallbackBanner />

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
        <KpiCard label="Facturas en el período" value={String(numFacturas)} icon={TrendingUp} loading={isLoading} />
        <KpiCard label="Facturado bruto MXN" sublabel="Antes de NC · base del documento" value={formatCurrency(totalMxn, "MXN")} icon={Banknote} loading={isLoading} />
        <KpiCard label="Facturado bruto USD" sublabel="Antes de NC · base del documento" value={formatCurrency(totalUsd, "USD")} icon={Coins} loading={isLoading} />
        <KpiCard label="Facturado bruto EUR" sublabel="Antes de NC · base del documento" value={formatCurrency(totalEur, "EUR")} icon={Coins} loading={isLoading} />
      </div>
      <p className="text-body-sm text-muted-foreground">
        En facturas históricas sin subtotal se usa el total registrado, que puede incluir IVA.
      </p>

      <TopProveedoresCard isLoading={isLoading} rows={topProveedores} facturasSinTipoCambio={facturasSinTipoCambio} />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <TrendingUp className="size-4 text-accent" /> Evolución mensual del importe facturado bruto
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div role="status" aria-label="Cargando evolución del período"><ChartSkeleton height={280} /></div>
          ) : evolucion.length === 0 ? (
            <EmptyStateInline icon={TrendingUp} message="Sin datos para graficar." className="py-4" />
          ) : (
            <div className="w-full h-[280px]">
              <ResponsiveContainer>
                <BarChart data={evolucion}>
                  <CartesianGrid stroke={CHART.border} strokeDasharray="3 3" opacity={0.3} />
                  <XAxis dataKey="mes" tick={CHART_TICK} stroke={CHART_AXIS_STROKE} />
                  <YAxis tick={CHART_TICK} stroke={CHART_AXIS_STROKE} />
                  <Tooltip
                    cursor={{ fill: CHART.border, fillOpacity: 0.15 }}
                    content={<ChartTooltip formatValue={(valor, serie) => formatCurrency(valor, serie.toUpperCase())} />}
                  />
                  <Legend itemSorter={(item) => ["mxn", "usd", "eur"].findIndex((key) => key === item.dataKey)} wrapperStyle={CHART_LEGEND_STYLE} formatter={(label) => <span className="text-foreground">{label}</span>} />
                  <Bar dataKey="mxn" name="MXN" fill={CHART.primary} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                  <Bar dataKey="usd" name="USD" fill={CHART.success} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                  <Bar dataKey="eur" name="EUR" fill={CHART.warning} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>
      </>}
    </PageContainer>
  );
}
