import { Receipt, Banknote, AlertCircle, Inbox } from "lucide-react";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { KpiCard } from "@/components/shared/KpiCard";
import { ROUTES } from "@/constants/routes";

interface Props {
  porFacturar: number;
  porPagarMxn: number;
  porPagarUsd: number;
  porPagarEur?: number;
  vencidoMxn: number;
  vencidoUsd: number;
  vencidoEur?: number;
  porCapturar: number;
  loading: boolean;
  /** Destino de la tarjeta "Por pagar" según los permisos del rol. */
  porPagarTo?: string;
}

function sublabelDivisas(usd: number, eur: number, fallback: string): string {
  const partes: string[] = [];
  if (usd > 0) partes.push(`+ ${formatCurrency(usd, "USD")}`);
  if (eur > 0) partes.push(`+ ${formatCurrency(eur, "EUR")}`);
  return partes.length > 0 ? partes.join(" · ") : fallback;
}

export function HoyKpiRow({
  porFacturar,
  porPagarMxn,
  porPagarUsd,
  porPagarEur = 0,
  vencidoMxn,
  vencidoUsd,
  vencidoEur = 0,
  porCapturar,
  loading,
  porPagarTo = ROUTES.COMPRAS_POR_PAGAR,
}: Props) {
  const vencidoTotal = vencidoMxn > 0 || vencidoUsd > 0 || vencidoEur > 0;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <KpiCard
        icon={Receipt}
        label="Por facturar"
        value={porFacturar}
        sublabel="Embarques con hueco"
        to={ROUTES.FACTURACION}
        variant={porFacturar > 0 ? "warning" : "default"}
        loading={loading}
      />
      <KpiCard
        icon={Banknote}
        label="Por pagar"
        value={formatCurrencyCompact(porPagarMxn, "MXN")}
        sublabel={sublabelDivisas(porPagarUsd, porPagarEur, "Facturas proveedor")}
        to={porPagarTo}
        variant="info"
        loading={loading}
      />
      <KpiCard
        icon={AlertCircle}
        label="Vencido (cartera)"
        value={formatCurrencyCompact(vencidoMxn, "MXN")}
        sublabel={sublabelDivisas(vencidoUsd, vencidoEur, "Cobranza")}
        to={ROUTES.CARTERA}
        variant={vencidoTotal ? "destructive" : "success"}
        loading={loading}
      />
      <KpiCard
        icon={Inbox}
        label="Por capturar (CxP)"
        value={porCapturar}
        sublabel="Conceptos sin factura"
        to={ROUTES.COMPRAS_POR_CAPTURAR}
        variant={porCapturar > 0 ? "warning" : "default"}
        loading={loading}
      />
    </div>
  );
}
