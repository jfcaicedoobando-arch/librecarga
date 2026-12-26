import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { Skeleton } from "@/components/ui/skeleton";
import { ArrowRight, FileWarning, PartyPopper } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { EmbarquesPendientesAdminCard } from "@/features/dashboard/components/EmbarquesPendientesAdminCard";

interface Props {
  huecoTotal: number;
  huecoUsd: number;
  huecoMxn: number;
  loading: boolean;
}

export function CierreAdminBlock({ huecoTotal, huecoUsd, huecoMxn, loading }: Props) {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <EmbarquesPendientesAdminCard enabled={true} />

      <Card>
        <CardHeader className="flex flex-row items-center justify-between space-y-0">
          <CardTitle className="flex items-center gap-2">
            <FileWarning className="h-4 w-4 text-warning" aria-hidden="true" />
            Hueco de facturación
          </CardTitle>
          <Button variant="link" size="sm" asChild className="h-auto p-0 text-body-sm">
            <Link to="/facturacion" className="flex items-center gap-1">
              Ver facturación <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </Link>
          </Button>
        </CardHeader>
        <CardContent>
          {loading ? (
            <Skeleton className="h-24 w-full" />
          ) : huecoTotal === 0 ? (
            <EmptyStateInline icon={PartyPopper} message="Sin huecos de facturación" className="py-6" />
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-center">
                <Tile label="Embarques" value={String(huecoTotal)} />
                <Tile
                  label="MXN"
                  value={formatCurrencyCompact(huecoMxn, "MXN")}
                  fullValue={formatCurrency(huecoMxn, "MXN")}
                />
                <Tile
                  label="USD"
                  value={formatCurrencyCompact(huecoUsd, "USD")}
                  fullValue={formatCurrency(huecoUsd, "USD")}
                />
              </div>
              <p className="text-body-sm text-muted-foreground text-center">
                Embarques con conceptos de venta pendientes de facturar.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function Tile({ label, value, fullValue }: { label: string; value: string; fullValue?: string }) {
  return (
    <div className="rounded-md border p-3 min-w-0">
      <p className="text-body-sm text-muted-foreground truncate">{label}</p>
      <Hint label={fullValue ?? value}>
        <p className="text-card-title font-semibold tabular-nums truncate">
          {value}
        </p>
      </Hint>
    </div>
  );
}
