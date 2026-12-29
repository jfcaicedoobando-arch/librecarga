/**
 * Encabezado de la sección "Historial de pagos" con badge de estado.
 * Extraído de `FacturaPagosSection` para bajar su complejidad ciclomática.
 */
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Badge } from "@/components/ui/badge";
import { CheckCircle2, Clock, Wallet } from "lucide-react";
import { formatCurrency } from "@/lib/formatters";
import type { SaldoFactura } from "@/lib/financial/saldoFactura";

interface Props {
  hayPagos: boolean;
  liquidada: boolean;
  pagada: boolean;
}

export function FacturaPagosHeader({ hayPagos, liquidada, pagada }: Props) {
  return (
    <header className="flex flex-wrap items-center justify-between gap-2">
      <SectionHeading icon={<Wallet aria-hidden className="size-4" />}>Historial de pagos</SectionHeading>
      {hayPagos && (
        <Badge variant={liquidada ? "success" : "secondary"} className="gap-1.5">
          {liquidada ? <CheckCircle2 aria-hidden className="size-3.5" /> : <Clock aria-hidden className="size-3.5" />}
          {liquidada ? (pagada ? "Factura pagada" : "Factura liquidada") : "Saldo pendiente"}
        </Badge>
      )}
    </header>
  );
}

export function ResumenPagos({ resumen, moneda, conNotas }: {
  resumen: SaldoFactura; moneda: string; conNotas: boolean;
}) {
  return (
    <dl className="lc-facts" aria-label="Saldo en moneda de la factura">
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
