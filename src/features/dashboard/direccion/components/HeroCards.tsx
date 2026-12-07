/**
 * Fila hero del Dashboard Dirección: utilidad, cartera vencida y facturación vs meta.
 * v13.5xx: migrado a `KpiCard` canónico — plano por defecto, color sólo en alarma.
 */
import { Link } from "react-router";
import { AlertTriangle, ArrowDown, ArrowRight, ArrowUp } from "lucide-react";
import { KpiCard } from "@/components/shared/KpiCard";
import { Progress } from "@/components/ui/progress";
import { formatCurrency, formatNumber, formatPercent } from "@/lib/formatters/numbers";
import {
  META_FACTURACION_CATEGORIA,
  META_FACTURACION_CLAVE,
  normalizarMetaFacturacion,
  useConfigValue,
} from "@/features/configuracion";
import { ROUTES } from "@/constants/routes";
import type { HeroKpis } from "@/features/dashboard/direccion/services/tipos";

function fmt(n: number): string { return formatCurrency(n, "MXN"); }

function DeltaMargen({ actual, previo }: { actual: number; previo: number }) {
  const delta = actual - previo;
  const Icon = delta > 0.05 ? ArrowUp : delta < -0.05 ? ArrowDown : ArrowRight;
  const color = delta > 0.05 ? "text-success" : delta < -0.05 ? "text-destructive" : "text-muted-foreground";
  return (
    <span className={`inline-flex items-center gap-1 text-body-sm tabular-nums ${color}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {delta >= 0 ? "+" : ""}{formatNumber(delta, { decimals: 1 })} pts vs mes anterior
    </span>
  );
}

export function HeroCards({ hero }: { hero: HeroKpis }) {
  const rawMeta = useConfigValue<unknown>(META_FACTURACION_CATEGORIA, META_FACTURACION_CLAVE, null);
  const meta = normalizarMetaFacturacion(rawMeta);
  const avance = meta !== null ? Math.min(100, (hero.facturado_mes_mxn / meta) * 100) : 0;
  const hayCarteraVencida = hero.cartera_vencida_mxn > 0;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
      <KpiCard
        label="Utilidad bruta del mes"
        value={fmt(hero.utilidad_mxn)}
        sublabel={`Margen ${formatPercent(hero.margen_pct)}`}
      >
        <DeltaMargen actual={hero.margen_pct} previo={hero.margen_pct_prev} />
      </KpiCard>

      <KpiCard
        label="Cartera vencida"
        value={fmt(hero.cartera_vencida_mxn)}
        icon={AlertTriangle}
        variant={hayCarteraVencida ? "destructive" : "default"}
        sublabel={`${hero.cartera_vencida_clientes} cliente${hero.cartera_vencida_clientes === 1 ? "" : "s"} con saldo vencido`}
      />

      <KpiCard
        label="Facturación del mes"
        value={fmt(hero.facturado_mes_mxn)}
        sublabel={meta !== null ? `${formatPercent(avance)} de la meta (${fmt(meta)})` : "Sin meta configurada"}
      >
        {meta !== null ? (
          <Progress
            value={avance}
            className="mt-1.5 h-2"
            aria-label={`Avance del ${formatPercent(avance)} respecto a la meta mensual`}
          />
        ) : (
          <Link
            to={`${ROUTES.CONFIGURACION}?tab=comercial`}
            className="inline-flex items-center text-body-sm text-muted-foreground hover:text-foreground underline underline-offset-4 transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            Configurar meta en Configuración
          </Link>
        )}
      </KpiCard>
    </div>
  );
}
