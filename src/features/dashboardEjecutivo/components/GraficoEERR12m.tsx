import { Alert, AlertDescription } from "@/components/ui/alert";
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { CHART, CHART_BAR_RADIUS, CHART_TICK, CHART_LEGEND_STYLE } from "@/lib/chartTokens";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import {
  ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis,
  Tooltip, Legend, CartesianGrid,
} from "recharts";
import { formatCompactNumber } from "@/lib/formatters/numbers";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { LineChart as LineChartIcon } from "lucide-react";
import type { PuntoEERR } from "@/features/dashboardEjecutivo/services";

interface Props {
  data: PuntoEERR[];
}

export function GraficoEERR12m({ data }: Props) {
  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle>EERR últimos 12 meses</CardTitle>
        <p className="text-body-sm text-muted-foreground">Comparativo mensual de ingresos, costos y utilidad neta (MXN).</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {data.some((punto) => punto.valuacion_no_verificada) && (
          <Alert variant="warning"><AlertDescription>Valuación histórica no verificada. Cifras conocidas de referencia; no confirman totales completos.</AlertDescription></Alert>
        )}
        {data.some((punto) => punto.valuacion?.completa === false) ? (
          <Alert variant="warning"><AlertDescription>Valuación incompleta: tendencia y proyección no disponibles hasta completar los tipos de cambio.</AlertDescription></Alert>
        ) : data.length < 2 ? (
          <EmptyStateInline icon={LineChartIcon} message="No hay suficientes datos para graficar la tendencia." hint="Se necesitan al menos 2 periodos." />
        ) : (
        <div className="space-y-1">
          <p className="text-label font-medium text-muted-foreground">Cifras en MXN</p>
          <div className="h-64" role="img" aria-label="Gráfica de estado de resultados de los últimos 12 meses en MXN">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={CHART.border} />
                <XAxis dataKey="periodo" tick={CHART_TICK} tickLine={false} />
                <YAxis tick={CHART_TICK} tickLine={false} width={56} tickFormatter={(v) => formatCompactNumber(v)} />
                <Tooltip content={<ChartTooltip formatValue={(v) => formatCompactNumber(v)} />} />
                <Legend itemSorter={(item) => ["ingresos", "costos", "utilidad"].findIndex((key) => key === item.dataKey)} wrapperStyle={CHART_LEGEND_STYLE} />
                <Bar dataKey="ingresos" name="Ingresos" fill={CHART.primary} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                <Bar dataKey="costos" name="Costos" fill={CHART.destructive} radius={CHART_BAR_RADIUS} isAnimationActive={false} />
                <Line
                  type="monotone"
                  dataKey="utilidad"
                  name="Utilidad"
                  stroke={CHART.accent}
                  strokeWidth={2.5}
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
