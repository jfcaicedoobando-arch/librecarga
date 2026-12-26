/**
 * Tendencia de 30 días del score y los hallazgos críticos basada en
 * `auditoria_snapshots`. Usa recharts (ya en el bundle del dashboard).
 */
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { CHART_TICK } from "@/lib/chartTokens";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartSkeleton } from "@/components/shared/ChartSkeleton";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { TrendingUp } from "lucide-react";
import { useAuditoriaSnapshots } from "@/features/auditoria/hooks";

export function AuditoriaTendenciaChart() {
  const { data, isLoading, isError, isFetching, refetch } = useAuditoriaSnapshots(30);

  function renderBody() {
    if (isLoading) return <ChartSkeleton height={192} />;
    if (isError) return <ErrorStateInline title="No se pudo cargar la tendencia" message="Reintenta para consultar el historial de auditoría." onRetry={() => void refetch()} retrying={isFetching} />;
    if (!data || data.length < 2) {
      return (
        <EmptyStateInline
          icon={TrendingUp}
          message="No hay suficientes datos para graficar la tendencia."
          hint="Se captura un snapshot por día automáticamente; vuelve mañana para ver la primera tendencia."
        />
      );
    }
    return (
      <ResponsiveContainer width="100%" height={200}>
            <LineChart
              data={data.map((s) => ({
                fecha: s.fecha.slice(5), // MM-DD
                score: s.score,
                criticos: s.criticos,
                pendientes: s.total_pendientes,
              }))}
              margin={{ top: 5, right: 10, left: 0, bottom: 0 }}
            >
              <CartesianGrid yAxisId="left" strokeDasharray="3 3" className="stroke-muted" />
              <XAxis dataKey="fecha" tick={CHART_TICK} />
              <YAxis yAxisId="left" tick={CHART_TICK} domain={[0, 100]} />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={CHART_TICK}
                allowDecimals={false}
              />
              <Tooltip content={<ChartTooltip />} />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="score"
                name="Score"
                stroke="hsl(var(--primary))"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="criticos"
                name="Críticos"
                stroke="hsl(var(--destructive))"
                strokeWidth={2}
                dot={false}
                isAnimationActive={false}
              />
              <Line
                yAxisId="right"
                type="monotone"
                dataKey="pendientes"
                name="Pendientes"
                stroke="hsl(var(--warning))"
                strokeWidth={1.5}
                dot={false}
                strokeDasharray="4 2"
                isAnimationActive={false}
              />
          </LineChart>
        </ResponsiveContainer>
    );
  }

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4" />
          Tendencia 30 días
        </CardTitle>
      </CardHeader>
      <CardContent>{renderBody()}</CardContent>
    </Card>
  );
}
