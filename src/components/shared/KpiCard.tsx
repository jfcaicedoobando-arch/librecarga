import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "lucide-react";
import { KpiBodyChip, KpiBodyInline, type KpiBodyProps } from "./KpiCardBody";
import {
  kpiVariantStyles,
  type KpiDeltaVariant,
  type KpiIconVariant,
  type KpiVariant,
} from "./kpiCard.tokens";

export type { KpiVariant,  } from "./kpiCard.tokens";

interface KpiCardProps {
  label: string;
  value: string | number;
  delta?: string;
  deltaVariant?: KpiDeltaVariant;
  icon?: LucideIcon;
  variant?: KpiVariant;
  /** Presentación del icono. `inline` (default) = a la derecha sin fondo.
   *  `chip` = a la izquierda, con fondo pastel tintado según variant. */
  iconVariant?: KpiIconVariant;
  sublabel?: string;
  /** Ayuda contextual (icono de info + tooltip junto al label). */
  hint?: string;
  /** Descripción completa accesible para valores compactos (p.ej. "USD 1.2M"). */
  valueTooltip?: string;
  onClick?: () => void;
  /** Si se pasa, la card activa un stretched `<Link to={...}>` (react-router). */
  to?: string;
  loading?: boolean;
  className?: string;
  children?: React.ReactNode;
}

/**
 * Tarjeta KPI canónica: label, valor, delta opcional, icono y variante semántica.
 *
 * v13.302.3: agregado `iconVariant="chip"`, `valueTooltip`, `children` y
 * variants `accent`/`secondary` para absorber el clon de `features/operaciones`.
 */
export function KpiCard({
  label,
  value,
  delta,
  deltaVariant = "neutral",
  icon: Icon,
  variant = "default",
  iconVariant = "inline",
  sublabel,
  hint,
  valueTooltip,
  onClick,
  to,
  loading = false,
  className,
  children,
}: KpiCardProps) {
  const valueStr = String(value ?? "");
  const interactive = Boolean(onClick) && !to;
  const clickable = Boolean(to) || interactive;

  const bodyProps: KpiBodyProps = {
    label, value, valueStr, loading, delta, deltaVariant, sublabel,
    Icon, variant, iconVariant, valueTooltip, hint,
    showArrow: Boolean(to), to, onClick: interactive ? onClick : undefined, children,
  };

  return (
    <Card
      aria-busy={loading || undefined}
      className={cn(
        "relative transition-shadow h-full min-w-0 overflow-hidden",
        kpiVariantStyles[variant],
        clickable && "group cursor-pointer hover:shadow-raised has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
        to && "hover:border-primary/40 hover:bg-muted/30",
        className,
      )}
    >
      {iconVariant === "chip" ? <KpiBodyChip {...bodyProps} /> : <KpiBodyInline {...bodyProps} />}
    </Card>
  );
}
