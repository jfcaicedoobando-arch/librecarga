import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

export function CotizacionCrmErrorAlert({
  error,
  disabled,
  onRetry,
}: {
  error: string;
  disabled: boolean;
  onRetry: () => void;
}) {
  return (
    <Alert variant="destructive" className="mb-4">
      <AlertTriangle className="h-4 w-4" />
      <AlertTitle>Falta el vínculo con el CRM</AlertTitle>
      <AlertDescription className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <span>
          La cotización se guardó como borrador, pero no se pudo ligar al prospecto u
          oportunidad del CRM: {error}
        </span>
        <Button size="sm" variant="outline" onClick={onRetry} disabled={disabled}>
          Reintentar vínculo y continuar
        </Button>
      </AlertDescription>
    </Alert>
  );
}
