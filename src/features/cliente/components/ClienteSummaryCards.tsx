import { Ship, ClipboardList, Users, DollarSign, AlertCircle, TrendingUp, TrendingDown, type LucideIcon } from "lucide-react";
import { KpiCard, type KpiVariant } from "@/components/shared/KpiCard";
import { KpiStrip } from "@/components/shared/KpiStrip";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";

interface Props {
  embarques: number;
  cotizaciones: number;
  contactos: number | null;
  facturadoMXN: number | null;
  pendienteMXN: number | null;
  profitMXN: number | null;
  /** Facturas/embarques excluidos por falta de tipo de cambio confiable (Ola 6 · M1). */
  facturasSinTc?: number;
  embarquesSinTc?: number;
  /** Oculta la tarjeta Utilidad cuando el rol no tiene permiso financiero. */
  showProfit?: boolean;
}

/**
 * v8.99.40: KPIs monetarios usan notación compacta (USD 1.2M / USD 845K) para
 * evitar truncamiento "USD …" en grids de 6 columnas estrechas. El valor completo
 * (formato `formatCurrency`, ej. "USD 1,234,567.89") se expone como tooltip nativo
 * mediante `valueTooltip`.
 *
 * v13.302.3: migrado al `KpiCard` canónico (`iconVariant="chip"`).
 * v13.571.0: migrado a `KpiStrip` (carrusel en móvil, 3 columnas en desktop)
 * para que la franja se comporte igual que la del detalle de proveedor.
 * v13.773.1 (Ola 6 · M1): los importes están en MXN convertidos con el TC de
 * cada documento — antes se rotulaban USD sumando monedas distintas. Cuando hay
 * documentos sin TC confiable se avisa en el subtítulo en lugar de callarlo.
 */
function buildMontoCard(
  label: string,
  monto: number | null,
  sublabel: string,
  icon: LucideIcon,
  variant: KpiVariant,
) {
  return {
    label,
    value: monto === null ? "—" : formatCurrencyCompact(monto, "MXN"),
    sublabel,
    tooltip: monto === null ? undefined : formatCurrency(monto, "MXN"),
    icon,
    variant,
  };
}

export default function ClienteSummaryCards({
  embarques,
  cotizaciones,
  contactos,
  facturadoMXN,
  pendienteMXN,
  profitMXN,
  facturasSinTc = 0,
  embarquesSinTc = 0,
  showProfit = true,
}: Props) {
  const avisoFacturas = facturasSinTc > 0
    ? ` · ${facturasSinTc} sin tipo de cambio (excluida${facturasSinTc === 1 ? "" : "s"})`
    : "";
  const avisoEmbarques = embarquesSinTc > 0
    ? ` · ${embarquesSinTc} embarque${embarquesSinTc === 1 ? "" : "s"} sin tipo de cambio`
    : "";
  const profitNegativo = profitMXN !== null && profitMXN < 0;
  const items: Array<{
    label: string;
    value: string;
    sublabel?: string;
    tooltip?: string;
    icon: LucideIcon;
    variant: KpiVariant;
  }> = [
    { label: "Embarques", value: String(embarques), sublabel: "Operaciones del cliente", icon: Ship, variant: "info" },
    { label: "Cotizaciones", value: String(cotizaciones), sublabel: "Histórico comercial", icon: ClipboardList, variant: "accent" },
    { label: "Contactos", value: contactos === null ? "—" : String(contactos), sublabel: "Exportadores / importadores", icon: Users, variant: "success" },
    buildMontoCard("Facturado", facturadoMXN, `Total emitido (MXN)${avisoFacturas}`, DollarSign, "secondary"),
    buildMontoCard("Por cobrar", pendienteMXN, `Saldo pendiente (MXN)${avisoFacturas}`, AlertCircle, "warning"),
    ...(showProfit
      ? [
          buildMontoCard(
            "Utilidad",
            profitMXN,
            `Utilidad acumulada (MXN)${avisoEmbarques}`,
            profitNegativo ? TrendingDown : TrendingUp,
            profitNegativo ? "destructive" : "success",
          ),
        ]
      : []),
  ];

  return (
    <KpiStrip desktopCols={3}>
      {items.map((it) => (
        <KpiCard
          key={it.label}
          label={it.label}
          value={it.value}
          sublabel={it.sublabel}
          valueTooltip={it.tooltip}
          icon={it.icon}
          variant={it.variant}
          iconVariant="chip"
        />
      ))}
    </KpiStrip>
  );
}
