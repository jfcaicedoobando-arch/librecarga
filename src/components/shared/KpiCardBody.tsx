import { Link } from "react-router";
import { CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ArrowUpRight, Info } from "lucide-react";
import { cn } from "@/lib/utils";
import { kpiIconChipClasses } from "@/lib/ui/kpiTones";
import type { LucideIcon } from "lucide-react";
import {
  kpiDeltaClass,
  kpiIconStyles,
  kpiValueSize,
  kpiVariantToTone,
  type KpiDeltaVariant,
  type KpiIconVariant,
  type KpiVariant,
} from "./kpiCard.tokens";

export interface KpiBodyProps {
  label: string;
  value: string | number;
  valueStr: string;
  loading: boolean;
  delta?: string;
  deltaVariant: KpiDeltaVariant;
  sublabel?: string;
  Icon?: LucideIcon;
  variant: KpiVariant;
  iconVariant: KpiIconVariant;
  valueTooltip?: string;
  /** Ayuda contextual: muestra un icono de info con tooltip junto al label. */
  hint?: string;
  /** Afordancia de navegación (flecha) cuando la card es un enlace. */
  showArrow?: boolean;
  to?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}

const LABEL_TEXT_CLASS = "block min-h-7 text-label leading-tight text-muted-foreground line-clamp-2";
const STRETCHED_TRIGGER_CLASS =
  "text-left focus-visible:outline-hidden after:absolute after:inset-0 after:content-[''] after:rounded-lg";

/** Fila de etiqueta canónica: hasta dos líneas visibles + hint opcional. */
function KpiLabel({
  label,
  hint,
  to,
  onClick,
}: {
  label: string;
  hint?: string;
  to?: string;
  onClick?: () => void;
}) {
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      {to ? (
        <Link to={to} className={STRETCHED_TRIGGER_CLASS}>
          <span className={LABEL_TEXT_CLASS}>{label}</span>
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={STRETCHED_TRIGGER_CLASS}>
          <span className={LABEL_TEXT_CLASS}>{label}</span>
        </button>
      ) : (
        <p className={LABEL_TEXT_CLASS}>{label}</p>
      )}
      {hint && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              aria-label={`Información: ${label}`}
              className="relative z-10 inline-flex min-h-11 min-w-11 -m-3 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:m-0 md:min-h-0 md:min-w-0"
            >
              <Info className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" className="max-w-[260px] text-body-sm">{hint}</TooltipContent>
        </Tooltip>
      )}
    </div>
  );
}

export function KpiBodyInline({
  label, value, valueStr, loading, delta, deltaVariant, sublabel, Icon, variant,
  valueTooltip, hint, showArrow, to, onClick, children,
}: KpiBodyProps) {
  return (
    <CardContent density="compact">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-1 min-w-0">
          <KpiLabel label={label} hint={hint} to={to} onClick={onClick} />
          {loading ? (
            <Skeleton className="h-7 w-20" />
          ) : (
            <p className={cn(kpiValueSize(valueStr, "inline"), "font-semibold tabular-nums leading-tight whitespace-normal break-words")}>
              {value}
              {valueTooltip && valueTooltip !== valueStr && (
                <span className="sr-only"> ({valueTooltip})</span>
              )}
            </p>
          )}
          {delta && <p className={cn("text-body-sm tabular-nums", kpiDeltaClass(deltaVariant))}>{delta}</p>}
          {sublabel && !delta && (
            <p className="text-label text-muted-foreground line-clamp-2 break-words">{sublabel}</p>
          )}
          {children}
        </div>
        {showArrow ? (
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
        ) : Icon ? (
          <Icon className={cn("h-5 w-5 shrink-0", kpiIconStyles[variant])} aria-hidden="true" />
        ) : null}
      </div>
    </CardContent>
  );
}

export function KpiBodyChip({
  label, value, valueStr, loading, delta, deltaVariant, sublabel, Icon, variant,
  valueTooltip, hint, showArrow, to, onClick, children,
}: KpiBodyProps) {
  const tone = kpiVariantToTone[variant];
  return (
    <CardContent density="compact">
      <div className="flex items-center gap-3 mb-2 min-w-0">
      {Icon && (
        <div
          aria-hidden="true"
          className={cn(
            "hidden sm:flex rounded-xl p-2.5 sm:p-3 shrink-0",
            kpiIconChipClasses(tone),
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </div>
      )}
        <KpiLabel label={label} hint={hint} to={to} onClick={onClick} />
        {showArrow && (
          <ArrowUpRight className="ml-auto h-3.5 w-3.5 shrink-0 text-muted-foreground transition-colors group-hover:text-primary" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0">
        {loading ? (
          <Skeleton className="h-8 w-24 mt-1" />
        ) : (
          <>
            <p
              className={cn(
                kpiValueSize(valueStr, "chip"),
                "font-semibold text-foreground tabular-nums leading-tight whitespace-normal break-words",
              )}
            >
              {value}
              {valueTooltip && valueTooltip !== valueStr && (
                <span className="sr-only"> ({valueTooltip})</span>
              )}
            </p>
            {delta && (
              <p className={cn("text-body-sm tabular-nums mt-0.5", kpiDeltaClass(deltaVariant))}>{delta}</p>
            )}
            {sublabel && !delta && (
              <p className="text-label text-muted-foreground line-clamp-2 break-words mt-0.5">
                {sublabel}
              </p>
            )}
          </>
        )}
        {children}
      </div>
    </CardContent>
  );
}
