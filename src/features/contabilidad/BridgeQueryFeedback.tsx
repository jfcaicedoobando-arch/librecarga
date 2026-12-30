import { AlertCircle } from "lucide-react";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { ReglaNegocioError } from "@/lib/errors/reglaNegocio";

interface Props {
  error: Error;
  message?: string;
  onRetry: () => void;
  retrying?: boolean;
}

export function BridgeQueryFeedback({ error, message = error.message, onRetry, retrying = false }: Props) {
  if (!(error instanceof ReglaNegocioError)) {
    return <ErrorStateInline message={message} onRetry={onRetry} retrying={retrying} />;
  }

  return (
    <Alert variant="warning" role="status">
      <AlertCircle className="size-4" aria-hidden />
      <AlertDescription>
        <p>{message}</p>
        <Button type="button" variant="outline" size="sm" className="mt-2" onClick={onRetry} disabled={retrying}>
          {retrying ? "Reintentando…" : "Reintentar"}
        </Button>
      </AlertDescription>
    </Alert>
  );
}
