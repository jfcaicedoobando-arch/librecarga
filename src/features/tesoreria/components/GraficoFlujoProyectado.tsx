/**
 * Gráfico combinado de barras (entradas/salidas) + línea de saldo proyectado.
 *
 * v13.735.0 — E-4: en móvil (<768px) se reduce la densidad de ticks del eje X
 * y se envuelve en un contenedor con scroll horizontal y ancho mínimo para
 * que el eje y la leyenda no se corten (antes desbordaban la tarjeta a 375px).
 */
import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid,
  Tooltip as RTooltip, Legend, ResponsiveContainer,
} from "recharts";
import type { SemanaFlujo } from "@/features/tesoreria/services";
import { formatCurrency, formatCompactNumber } from "@/lib/formatters/numbers";
import { CHART_TICK, CHART_LEGEND_STYLE } from "@/lib/chartTokens";
import { ChartTooltip } from "@/components/shared/ChartTooltip";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useIsMobile } from "@/hooks/shared";
import { LineChart as LineChartIcon } from "lucide-react";

interface Props { semanas: SemanaFlujo[]; saldoDisponible?: boolean }

export default function GraficoFlujoProyectado({ semanas, saldoDisponible = true }: Props) {
  const isMobile = useIsMobile();
  const data = semanas.map((s) => ({
    semana: s.semana_iso.slice(5),
    Entradas: Math.round(s.entradas_mxn),
    Salidas: -Math.round(s.salidas_mxn),
    Saldo: saldoDisponible ? Math.round(s.saldo_proyectado_mxn) : null,
  }));

  if (data.length < 2) {
    return (
      <EmptyStateInline icon={LineChartIcon} message="No hay suficientes datos para graficar la tendencia." hint="Se necesitan al menos 2 semanas." />
    );
  }

  // En móvil se muestra ~1 de cada 2 etiquetas del eje X para que no se
  // amontonen, y el contenedor crece a un ancho mínimo con scroll horizontal
  // en vez de comprimir la gráfica hasta cortar ejes/leyenda.
  // VIZ-01 (Desktop HD 1280×720 · DPR 2 → 665 CSS px): el ancho mínimo inline
  // (672px) obligaba a la tarjeta a crecer más que `main`, y el encabezado con
  // el enlace "Ver 90 días" quedaba fuera de la vista sin scroll utilizable.
  // La gráfica ahora se adapta al ancho disponible y sólo baja la densidad de
  // ticks en pantallas angostas.
  const tickInterval = isMobile ? Math.ceil(data.length / 6) : 0;

  return (
    <div className="min-w-0">
      <p className="text-label text-muted-foreground mb-1">MXN</p>
      <div className="min-w-0">
        <div className="min-w-0">
          <ResponsiveContainer width="100%" height={300}>
            <ComposedChart data={data} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
              <XAxis dataKey="semana" tick={CHART_TICK} interval={tickInterval} />
              <YAxis tick={CHART_TICK} tickFormatter={(v) => formatCompactNumber(Number(v))} />
              <RTooltip content={<ChartTooltip formatValue={(v, serie) => formatCurrency(serie === "Salidas" ? Math.abs(v) : v, "MXN")} />} />
              <Legend itemSorter={(item) => ["Entradas", "Salidas", "Saldo"].findIndex((key) => key === item.dataKey)} wrapperStyle={CHART_LEGEND_STYLE} />
              <Bar dataKey="Entradas" fill="hsl(var(--kpi-success))" isAnimationActive={false} />
              <Bar dataKey="Salidas" fill="hsl(var(--destructive))" isAnimationActive={false} />
              {saldoDisponible && <Line type="monotone" dataKey="Saldo" stroke="hsl(var(--kpi-info))" strokeWidth={2} dot={{ r: 3 }} isAnimationActive={false} />}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
