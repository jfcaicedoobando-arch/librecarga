/**
 * Semáforo de "listo para facturar" del nuevo receptor: indica qué dato fiscal
 * falta y ofrece el enlace al expediente del cliente para corregirlo.
 */
import { AlertTriangle, CheckCircle2, ExternalLink } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  pendientesReceptorFiscal,
  type ReceptorFiscal,
} from "@/features/facturacion/domain/refacturacionValidaciones";

interface Props {
  clienteId: string | null;
  receptor: ReceptorFiscal | null;
}

export function ReceptorFiscalSemaforo({ clienteId, receptor }: Props) {
  if (!clienteId || !receptor) return null;
  const faltan = pendientesReceptorFiscal(receptor);

  if (faltan.length === 0) {
    return (
      <Alert variant="success" role="status">
        <CheckCircle2 className="h-4 w-4" aria-hidden />
        <AlertDescription>
          El receptor tiene RFC, régimen fiscal y código postal: listo para facturar.
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <Alert variant="warning">
      <AlertTriangle className="h-4 w-4" aria-hidden />
      <AlertDescription className="space-y-2">
        <p>
          Faltan datos fiscales del receptor: <strong>{faltan.join(", ")}</strong>. Corrígelos en
          el expediente del cliente antes de abrir el caso.
        </p>
        <Button variant="outline" size="sm" asChild>
          <a href={`/clientes/${clienteId}`} target="_blank" rel="noreferrer">
            <ExternalLink className="h-4 w-4 mr-1" /> Abrir expediente del cliente
          </a>
        </Button>
      </AlertDescription>
    </Alert>
  );
}
