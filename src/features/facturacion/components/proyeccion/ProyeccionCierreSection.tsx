import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { CheckCircle2, Clock, TrendingUp } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/formatters";
import { claseTonoMargen, UMBRAL_MARGEN_OPERATIVO } from "@/lib/ui/margen";
import { CierreCard } from "../CierreCard";
import { SectionHeading } from "@/components/shared/SectionHeading";

interface Kpis {
  facturados: number;
  totalExpedientes: number;
  avancePct: number;
  ventaFacturadaUsd: number;
  ventaFacturadaMxn: number;
  pendientes: number;
  ventaPendienteUsd: number;
  ventaPendienteMxn: number;
  ventaProyUsd: number;
  ventaProyMxn: number;
  costoTotalMxn: number;
  margenProyPct: number;
  profitProyMxn: number;
}

interface Props {
  k: Kpis;
  mesLabel: string;
  filtrado?: boolean;
}

export function ProyeccionCierreSection({ k, mesLabel, filtrado = false }: Props) {
  const profitTone = claseTonoMargen(k.margenProyPct, { umbrales: UMBRAL_MARGEN_OPERATIVO });
  return (
    <Card>
      <CardContent className="p-5">
        <SectionHeading
          as="h3"
          variant="overline"
          className="mb-4"
          actions={
            <Badge variant="outline" className="tabular-nums text-body-sm">
              {k.facturados}/{k.totalExpedientes} facturados · {formatPercent(k.avancePct, 0)}
            </Badge>
          }
        >
          Cierre {mesLabel}{filtrado ? " - filtros aplicados" : ""}
        </SectionHeading>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
          <CierreCard
            tone="success"
            icon={CheckCircle2}
            titulo="Facturado"
            embarques={k.facturados}
            lineas={[
              { label: "USD", value: formatNumber(k.ventaFacturadaUsd, { decimals: 2 }), emphasis: true },
              { label: "MXN", value: formatNumber(k.ventaFacturadaMxn, { decimals: 2 }), emphasis: true },
            ]}
          />
          <CierreCard
            tone="warning"
            icon={Clock}
            titulo="Pendiente de facturar"
            embarques={k.pendientes}
            lineas={[
              { label: "USD", value: formatNumber(k.ventaPendienteUsd, { decimals: 2 }), emphasis: true },
              { label: "MXN", value: formatNumber(k.ventaPendienteMxn, { decimals: 2 }), emphasis: true },
            ]}
          />
          <CierreCard
            tone="info"
            icon={TrendingUp}
            titulo={filtrado ? "Proyectado (resultados filtrados)" : "Proyectado (total del mes)"}
            embarques={k.totalExpedientes}
            lineas={[
              { label: "Venta USD", value: formatNumber(k.ventaProyUsd, { decimals: 2 }) },
              { label: "Venta MXN", value: formatNumber(k.ventaProyMxn, { decimals: 2 }) },
              { label: "Costo MXN", value: formatNumber(k.costoTotalMxn, { decimals: 2 }), className: "text-muted-foreground" },
              {
                label: `Profit (${formatPercent(k.margenProyPct, 1)})`,
                value: formatCurrency(k.profitProyMxn, "MXN"),
                emphasis: true,
                className: profitTone,
              },
            ]}
          />
        </div>

        <div className="mt-4">
          <div className="flex items-center justify-between text-body-sm text-muted-foreground mb-1.5">
            <span>Avance de facturación</span>
            <span className="tabular-nums font-medium">{formatPercent(k.avancePct, 0)}</span>
          </div>
          <Progress value={k.avancePct} className="h-2" />
        </div>
      </CardContent>
    </Card>
  );
}
