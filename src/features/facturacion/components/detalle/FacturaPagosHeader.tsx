/**
 * Encabezado de la sección "Historial de pagos" con badge de estado.
 * Extraído de `FacturaPagosSection` para bajar su complejidad ciclomática.
 */
import { CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Clock, Wallet } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import type { SaldoFactura } from "@/lib/financial/saldoFactura";

interface Props {
  hayPagos: boolean;
  liquidada: boolean;
}

export function FacturaPagosHeader({ hayPagos, liquidada }: Props) {
  return (
    <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
      <CardTitle className="flex items-center gap-2">
        <Wallet aria-hidden className="size-4 text-muted-foreground" /> Historial de pagos
      </CardTitle>
      {hayPagos && (
        <Badge variant={liquidada ? "success" : "secondary"} className="gap-1.5">
          {liquidada ? <CheckCircle2 aria-hidden className="size-3.5" /> : <Clock aria-hidden className="size-3.5" />}
          {liquidada ? "Factura liquidada" : "Saldo pendiente"}
        </Badge>
      )}
    </CardHeader>
  );
}

export function ResumenPagos({ resumen, moneda, conNotas }: {
  resumen: SaldoFactura; moneda: string; conNotas: boolean;
}) {
  return (
    <dl className="flex flex-wrap justify-between gap-x-6 gap-y-3 border-t pt-4 tabular-nums">
      <div>
        <dt className="text-overline">Total factura</dt>
        <dd className="text-section wrap-anywhere">{formatCurrency(resumen.total, moneda)}</dd>
      </div>
      <div>
        <dt className="text-overline">Pagado</dt>
        <dd className="text-section wrap-anywhere">{formatCurrency(resumen.pagado, moneda)}</dd>
      </div>
      {conNotas && <div>
        <dt className="text-overline">Notas de crédito</dt>
        <dd className="text-section wrap-anywhere">{formatCurrency(resumen.notasCredito, moneda)}</dd>
      </div>}
      <div>
        <dt className="text-overline">Saldo</dt>
        <dd className={`text-section wrap-anywhere ${resumen.liquidada ? "text-success" : "text-accent"}`}>
          {formatCurrency(resumen.saldo, moneda)}
        </dd>
      </div>
    </dl>
  );
}
