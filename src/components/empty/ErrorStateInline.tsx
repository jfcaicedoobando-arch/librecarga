import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * Error state COMPACTO para vistas financieras: distingue "sin datos" de
 * "falló la carga" y ofrece un botón "Reintentar" cuando `onRetry` está
 * definido. Auditoría Profit Fase 1.
 */
interface Props {
  /** Título principal del error */
  title?: string;
  /** Mensaje detallado (por ejemplo `error.message`) */
  message: string;
  /** Handler opcional para reintentar la carga */
  onRetry?: () => void;
  /** Indica que la operación de reintento está en curso */
  retrying?: boolean;
  /** Etiqueta personalizada del botón de reintento. */
  retryLabel?: string;
  /** Clases extra */
  className?: string;
}

export function ErrorStateInline({
  title = "No pudimos cargar la información",
  message,
  onRetry,
  retrying = false,
  retryLabel = "Reintentar",
  className,
}: Props) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-center justify-center gap-3 text-center py-8 px-4",
        "border border-destructive/50 bg-destructive/10 dark:bg-destructive/15 rounded-md text-destructive",
        className,
      )}
    >
      <AlertTriangle className="h-8 w-8" strokeWidth={1.5} aria-hidden="true" />
      <div className="space-y-1">
        <p className="text-body font-medium">{title}</p>
        <p className="text-body-sm text-foreground max-w-md break-words">{message}</p>
      </div>
      {onRetry && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRetry}
          disabled={retrying}
          className="gap-2 text-foreground"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", retrying && "animate-spin")} aria-hidden="true" />
          {retrying ? "Reintentando…" : retryLabel}
        </Button>
      )}
    </div>
  );
}
