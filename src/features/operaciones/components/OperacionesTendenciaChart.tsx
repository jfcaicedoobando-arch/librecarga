/**
 * Gráfico de tendencia de cargas (Operaciones).
 * Extraído de `pages/dashboard/Operaciones.tsx` para permitir lazy-load de
 * `recharts` (sub-loop 5.3). Sólo se monta cuando la página termina su
 * primer paint, evitando bloquear el TTI con los ~95 KB gzip del chunk.
 */
import {
  LineChart,
  Line,
  Legend,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
} from "recharts";
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { CHART_TICK, CHART_LEGEND_STYLE } from "@/lib/chartTokens";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { LineChart as LineChartIcon } from "lucide-react";

interface Props {
  data: Array<{ mes: string; creadas: number; llegadas: number }>;
}

export default function OperacionesTendenciaChart({ data }: Props) {
  if (data.length < 2) {
    return (
      <EmptyStateInline icon={LineChartIcon} message="No hay suficientes datos para graficar la tendencia." hint="Se necesitan al menos 2 meses." />
    );
  }

  return (
    <ResponsiveContainer width="100%" height={260}>
      <LineChart data={data} margin={{ top: 20, right: 20, left: 0, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
        <XAxis dataKey="mes" tick={CHART_TICK} />
        <YAxis allowDecimals={false} tick={CHART_TICK} />
        <RechartsTooltip content={<ChartTooltip />} />
        <Legend wrapperStyle={CHART_LEGEND_STYLE} />
        <Line
          type="monotone"
          dataKey="creadas"
          name="Por ETD"
          stroke="hsl(var(--kpi-info))"
          strokeWidth={2}
          dot={{ r: 4, fill: "hsl(var(--kpi-info))" }}
        />
        <Line
          type="monotone"
          dataKey="llegadas"
          name="Llegadas"
          stroke="hsl(var(--kpi-success))"
          strokeDasharray="6 4"
          strokeWidth={2}
          dot={{ r: 4, fill: "hsl(var(--kpi-success))" }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
