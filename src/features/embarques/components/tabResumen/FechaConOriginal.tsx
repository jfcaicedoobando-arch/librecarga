import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { differenceInCalendarDays } from "date-fns/differenceInCalendarDays";
import { formatDate, PLACEHOLDER_VACIO } from "@/lib/formatters";

export function FechaConOriginal({ actual, original }: { actual: string | null; original: string | null | undefined }) {
  // VB-30: placeholder vacío unificado (em dash).
  if (!actual && !original) return <>{PLACEHOLDER_VACIO}</>;
  const actualLabel = actual ? formatDate(actual) : PLACEHOLDER_VACIO;
  if (!original || !actual || original === actual) {
    return <>{actualLabel}</>;
  }
  const diff = differenceInCalendarDays(new Date(actual + "T00:00:00"), new Date(original + "T00:00:00"));
  const signo = diff > 0 ? `+${diff}d` : `${diff}d`;
  const tono = diff > 0
    ? "bg-warning/10 text-warning border-warning/30"
    : "bg-success/10 text-success border-success/30";
  return (
    <span className="inline-flex items-center gap-2">
      <span>{actualLabel}</span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Badge tabIndex={0} variant="outline" className={`text-label font-normal focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring ${tono}`}>
            Original: {formatDate(original)} ({signo})
          </Badge>
        </TooltipTrigger>
        <TooltipContent>Fecha cotizada al cliente. La fecha actual difiere {signo} respecto a la original.</TooltipContent>
      </Tooltip>
    </span>
  );
}
