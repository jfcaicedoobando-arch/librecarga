import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatFechaHora } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface FreshnessBadgeProps {
  updatedAt?: number;
  onRefresh?: () => void;
  isFetching?: boolean;
  className?: string;
}

/** Indicador de frescura de datos con botón opcional de recarga manual. */
export function FreshnessBadge({ updatedAt, onRefresh, isFetching = false, className }: FreshnessBadgeProps) {
  if (!updatedAt && !onRefresh) return null;
  return (
    <div className={cn("inline-flex items-center gap-1.5 text-label text-muted-foreground", className)}>
      {updatedAt ? (
        <span className="tabular-nums">Actualizado {formatFechaHora(new Date(updatedAt).toISOString())}</span>
      ) : null}
      {onRefresh ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 md:h-7 md:w-7"
          onClick={onRefresh}
          disabled={isFetching}
          aria-label="Actualizar datos"
        >
          <RefreshCw className={cn("size-3.5", isFetching && "animate-spin")} aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}
