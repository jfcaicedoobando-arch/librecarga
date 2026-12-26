import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { ArrowRight, ChevronRight, PartyPopper, Receipt } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { DrilldownRow } from "@/components/shared/dataTable/DrilldownRow";
import { CUBETAS_VENCIDAS, type ResumenAgingPorMoneda } from "@/features/dashboard/finance/domain/carteraAging";
import { AGING_SOFT_CLASS, CUBETA_LABELS, CUBETA_NIVEL } from "@/lib/aging/buckets";
import { Hint } from "@/components/shared/Hint";

interface FacturaVencida {
  id: string;
  numero: string;
  cliente_nombre: string;
  saldo: number;
  moneda: string;
  dias_vencido: number;
}

interface Props {
  /** Resumen calculado por `resumirAgingPorMoneda`, separado por moneda. */
  aging: ResumenAgingPorMoneda;
  facturasVencidas: FacturaVencida[];
  loading: boolean;
}

export function CobranzaBlock({ aging, facturasVencidas, loading }: Props) {
  const monedas = aging?.monedas ?? [];
  const tieneVencido = aging?.tieneVencido ?? false;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>Cobranza — Antigüedad de saldos</CardTitle>
        <Button variant="link" size="sm" asChild className="h-auto p-0 text-body-sm">
            <Link to="/cobranza" className="flex items-center gap-1">
              Ver cartera <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <Skeleton className="h-20 w-full" />
        ) : !tieneVencido ? (
          <EmptyStateInline icon={PartyPopper} message="Sin saldo vencido" className="py-4" />
        ) : (
          <div className="space-y-4">
            {monedas.map(({ moneda, buckets, totalVencido }) => (
              <div key={moneda} className="space-y-2">
                <div className="flex items-center justify-between text-body-sm">
                  <Badge variant="outline" className="font-mono text-label">
                    {moneda}
                  </Badge>
                  <span className="text-muted-foreground tabular-nums">
                    Total vencido: <strong className="text-foreground">{formatCurrency(totalVencido, moneda)}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CUBETAS_VENCIDAS.map((cubeta) => {
                    const value = buckets[cubeta];
                    const pct = totalVencido > 0 ? (value / totalVencido) * 100 : 0;
                    return (
                      <div key={cubeta} className="space-y-1">
                        <div className="h-20 flex flex-col justify-end rounded-md border bg-muted/30 relative overflow-hidden">
                          <div
                            className={AGING_SOFT_CLASS[CUBETA_NIVEL[cubeta]]}
                            style={{ height: `${Math.max(pct, value > 0 ? 8 : 0)}%` }}
                          />
                        </div>
                        <p className="text-label text-muted-foreground text-center">
                          {CUBETA_LABELS[cubeta]}
                        </p>
                        <Hint label={formatCurrency(value, moneda)}>
                          <p className="text-body-sm font-semibold text-center tabular-nums truncate">
                            {formatCurrencyCompact(value, moneda)}
                          </p>
                        </Hint>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}

        <div>
          <p className="text-body-sm font-medium text-muted-foreground mb-2">
            Top 10 facturas vencidas
          </p>
          {loading ? (
            <ListSkeleton rows={4} />
          ) : facturasVencidas.length === 0 ? (
            <EmptyStateInline icon={Receipt} message="Sin facturas vencidas" className="py-4" />
          ) : (
            <ul className="divide-y rounded-md border">
              {facturasVencidas.map((f) => (
                <DrilldownRow
                  key={f.id}
                  as="li"
                  href={`/facturacion/${f.id}`}
                  ariaLabel={`Abrir factura ${f.numero}`}
                  className="px-3 py-2.5 min-h-11 text-body flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 hover:bg-muted/50 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-mono font-medium truncate">{f.numero}</p>
                    <p className="text-body-sm text-muted-foreground truncate">
                      {f.cliente_nombre}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-body tabular-nums font-semibold whitespace-nowrap">
                      {formatCurrency(f.saldo, f.moneda)}
                    </span>
                    <Badge variant="outline" className="text-label border-destructive/40 text-destructive whitespace-nowrap">
                      {f.dias_vencido} d
                    </Badge>
                    <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" aria-hidden="true" />
                  </div>
                </DrilldownRow>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
