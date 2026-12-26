/**
 * Franja de resumen del pipeline: total estimado, meta y ponderado por probabilidad.
 * P1-CRM: las oportunidades pueden estar en MXN/USD/EUR; nunca se suman
 * monedas distintas ni se etiqueta el total como MXN — se muestran subtotales
 * separados por moneda (p. ej. "$1,000.00 MXN · $500.00 USD").
 */
import { Card, CardContent } from "@/components/ui/card";
import { copiaOportunidadesVisibles } from "@/features/crm/routes/oportunidadesContadorCopy";
import { TrendingUp, Target, Scale } from "lucide-react";
import { formatCurrency, porcentajeEntero } from "@/lib/formatters";
import { totalesEtapa, type TotalesEtapaMoneda } from "@/features/crm/domain/criterios";
import type { CrmOportunidadRow, CrmEtapaRow } from "@/features/crm/hooks";
import { resumenEtapasVisibles } from "@/features/crm/domain/resumenEtapasVisibles";
import { pluralizar } from "@/lib/format/pluralizar";

interface Props {
  oportunidades: CrmOportunidadRow[];
  etapas: Pick<CrmEtapaRow, "id" | "tipo">[];
}

function textoPorMoneda(porMoneda: TotalesEtapaMoneda[], campo: "estimado" | "meta" | "ponderado"): string {
  if (porMoneda.length === 0) return formatCurrency(0, "MXN");
  return porMoneda.map((p) => formatCurrency(p[campo], p.moneda)).join(" · ");
}

export default function PipelineResumen({ oportunidades, etapas }: Props) {
  const t = totalesEtapa(oportunidades);
  const estados = resumenEtapasVisibles(oportunidades, etapas);
  // El % de meta capturada sólo tiene sentido comparando dentro de la misma
  // moneda; con monedas mezcladas no hay una cifra única que no sea inventada.
  const unicaMoneda = t.porMoneda.length === 1 ? t.porMoneda[0] : null;
  const cumplimiento = unicaMoneda ? porcentajeEntero(unicaMoneda.estimado, unicaMoneda.meta) : null;

  const items = [
    { icon: TrendingUp, label: "Estimado", valor: textoPorMoneda(t.porMoneda, "estimado") },
    { icon: Target, label: "Meta", valor: textoPorMoneda(t.porMoneda, "meta") },
    { icon: Scale, label: "Ponderado", valor: textoPorMoneda(t.porMoneda, "ponderado") },
  ];

  return (
    <Card>
      <CardContent density="tight" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
        {items.map(({ icon: Icon, label, valor }) => (
          <div key={label} className="flex items-center gap-2">
            <Icon className="size-4 text-muted-foreground" />
            <div>
              <div className="text-overline text-muted-foreground">{label}</div>
              <div className="text-body font-semibold tabular-nums">{valor}</div>
            </div>
          </div>
        ))}
        <div className="ml-auto text-body-sm text-muted-foreground tabular-nums">
          <p>{copiaOportunidadesVisibles(t.cantidad)}</p>
          <p>{pluralizar(estados.abiertas, "abierta")} · {pluralizar(estados.ganadas, "ganada")} · {pluralizar(estados.perdidas, "perdida")}{estados.sinEtapa > 0 ? ` · ${estados.sinEtapa} sin etapa` : ""}</p>
          {cumplimiento != null ? <p>{cumplimiento}% de la meta capturada</p> : null}
        </div>
      </CardContent>
    </Card>
  );
}
