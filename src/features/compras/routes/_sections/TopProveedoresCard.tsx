/**
 * Card "Top 10 proveedores por importe facturado bruto" para /compras/reportes.
 * Extraído de `ComprasReportes.tsx` (v13.317.9).
 */
import { Building2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency } from "@/lib/formatters";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useExchangeRates } from "@/features/catalogos/hooks";

import type { TopProveedorAgregado } from "../../services/reportesAgregados";

interface Props {
  isLoading: boolean;
  rows: TopProveedorAgregado[];
  facturasSinTipoCambio: number;
}

export function TopProveedoresCard({ isLoading, rows, facturasSinTipoCambio }: Props) {
  // EC-10: el ranking ordena por equivalente en MXN; si el T/C es de respaldo
  // (17.25 operativo, no fiscal) el orden es estimado y hay que decirlo.
  const { data: rates } = useExchangeRates();
  const hayDivisa = rows.some((r) => r.usd > 0 || r.eur > 0);
  const tcEstimado = rates?.esFallback === true && hayDivisa;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Building2 className="h-4 w-4 text-accent" /> Top 10 proveedores por importe facturado bruto
        </CardTitle>
        <p className="text-body-sm text-muted-foreground">
          Sin IVA y antes de notas de crédito. Ordenados por equivalente en MXN.
        </p>
        {facturasSinTipoCambio > 0 && (
          <p className="text-body-sm text-warning" role="status">
            Orden parcial · Falta tipo de cambio en {facturasSinTipoCambio} {facturasSinTipoCambio === 1 ? "factura" : "facturas"}.
          </p>
        )}
        {tcEstimado ? (
          <p className="text-label text-warning">
            Orden calculado con tipo de cambio estimado (no oficial): úsalo sólo como referencia.
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="p-0">
        {isLoading ? (
          <EmptyStateInline loading message="Cargando…" />
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-body-sm text-muted-foreground">
            Sin facturas en el período seleccionado.
          </div>
        ) : (
          <div className="divide-y">
            {rows.map((p, i) => (
              <div key={p.nombre + i} className="flex items-center justify-between px-4 py-2 text-body-sm">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="text-label font-mono text-muted-foreground w-5">{i + 1}.</span>
                  <span className="truncate font-medium">{p.nombre}</span>
                  <span className="text-label text-muted-foreground">
                    ({p.count} {p.count === 1 ? "factura" : "facturas"})
                    {p.sinTipoCambio > 0 && <span className="ml-2 text-warning">Equivalente parcial</span>}
                  </span>
                </div>
                <div className="flex gap-4 tabular-nums text-label">
                  {p.mxn > 0 && <span>{formatCurrency(p.mxn, "MXN")}</span>}
                  {p.usd > 0 && <span>{formatCurrency(p.usd, "USD")}</span>}
                  {p.eur > 0 && <span>{formatCurrency(p.eur, "EUR")}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
