/**
 * ForecastMultiMesChart — visualiza los últimos meses reales de EERR (barras)
 * más N meses proyectados (línea + banda de confianza).
 *
 * v13.300.33 · Batch F · forecast multi-mes
 */
import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { CHART, CHART_BAR_RADIUS, CHART_TICK, CHART_LEGEND_STYLE } from "@/lib/chartTokens";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  ResponsiveContainer, ComposedChart, Bar, Line, Area, XAxis, YAxis,
  Tooltip, Legend, CartesianGrid,
} from "recharts";
import { formatCompactNumber } from "@/lib/formatters/numbers";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { LineChart as LineChartIcon } from "lucide-react";
import { computeForecast } from "@/features/dashboardEjecutivo/domain/forecast";
import { ymMx } from "@/lib/date/mx";
import type { PuntoEERR } from "@/features/dashboardEjecutivo/services";

interface Props {
  historico: PuntoEERR[];
  mesesAdelante?: number;
}

export function ForecastMultiMesChart({ historico, mesesAdelante = 3 }: Props) {
  // Ola 4 · N46: el mes en curso es parcial y no debe promediarse en el forecast.
  const data = computeForecast(historico, mesesAdelante, ymMx());
  const suficiente = historico.length >= 3;

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>Forecast de ingresos</CardTitle>
        <p className="text-body-sm text-muted-foreground">
          Meses reales + proyección {mesesAdelante} meses (promedio móvil 3m, banda ±15%).
          El mes en curso es parcial y se excluye del promedio.
        </p>
      </CardHeader>
      <CardContent>
        {historico.some((punto) => punto.valuacion_no_verificada) ? (
          <Alert variant="warning"><AlertDescription>Forecast no disponible: valuación histórica no verificada.</AlertDescription></Alert>
        ) : historico.some((punto) => punto.valuacion?.completa === false) ? (
          <Alert variant="warning"><AlertDescription>Valuación incompleta: tendencia y proyección no disponibles hasta completar los tipos de cambio.</AlertDescription></Alert>
        ) : !suficiente ? (
          <EmptyStateInline icon={LineChartIcon} message="No hay suficientes datos para graficar la tendencia." hint="Se requieren al menos 3 meses de historia para proyectar." />
        ) : (
          <div className="space-y-1">
            <p className="text-label font-medium text-muted-foreground">Cifras en MXN</p>
            <div className="h-64" role="img" aria-label={`Gráfica de forecast de ingresos para los próximos ${mesesAdelante} meses en MXN`}>
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke={CHART.border} />
                  <XAxis dataKey="periodo" tick={CHART_TICK} tickLine={false} />
                  <YAxis tick={CHART_TICK} tickLine={false} width={56} tickFormatter={(v) => formatCompactNumber(v)} />
                  <Tooltip content={<ChartTooltip formatValue={(v) => formatCompactNumber(v)} />} />
                  <Legend itemSorter={(item) => ["banda_max", "banda_min", "ingresos", "proyeccion"].findIndex((key) => key === item.dataKey)} wrapperStyle={CHART_LEGEND_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="banda_max"
                    stroke="none"
                    fill={CHART.accent}
                    fillOpacity={0.18}
                    name="Banda +15%"
                    isAnimationActive={false}
                  />
                  <Area
                    type="monotone"
                    dataKey="banda_min"
                    stroke="none"
                    fill="hsl(var(--card))"
                    fillOpacity={1}
                    name="Banda -15%"
                    isAnimationActive={false}
                  />
                  <Bar dataKey="ingresos" name="Ingresos reales" fill={CHART.primary} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                  <Line
                    type="monotone"
                    dataKey="proyeccion"
                    name="Proyección"
                    stroke={CHART.accent}
                    strokeWidth={2.5}
                    strokeDasharray="4 4"
                    dot={{ r: 3 }}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
