import { Link } from "react-router";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { ArrowRight, Wallet, TrendingUp, TrendingDown, ChevronRight, PartyPopper } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { formatCurrency, formatFechaEs } from "@/lib/formatters";
import { DrilldownRow } from "@/components/shared/dataTable/DrilldownRow";
import type { ResumenTesoreria } from "@/features/tesoreria/domain";

interface CxpItem {
  id: string;
  folio_proveedor: string;
  proveedor_nombre: string;
  saldo: number;
  moneda: string;
  fecha_vencimiento: string | null;
  embarque_id?: string | null;
}

interface Props {
  tesoreria: ResumenTesoreria | undefined;
  cxpPorPagar: CxpItem[];
  loading: boolean;
}

const sumMoneda = (cuentas: ResumenTesoreria["cuentas"], m: string) =>
  cuentas.filter((c) => c.moneda === m).reduce((s, c) => s + c.saldo, 0);

const z0 = (v: number | undefined): number => v ?? 0;

export function PagosCajaBlock({ tesoreria, cxpPorPagar, loading }: Props) {
  const cuentas = tesoreria?.cuentas ?? [];
  const flujo = tesoreria?.flujo;

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0">
        <CardTitle>Pagos & Caja</CardTitle>
        <Button variant="link" size="sm" asChild className="h-auto p-0 text-body-sm">
            <Link to="/tesoreria" className="flex items-center gap-1">
              Ver tesorería <ArrowRight className="size-3" aria-hidden="true" />
            </Link>
          </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <MonedaTile
            label="Saldo en bancos"
            mxn={sumMoneda(cuentas, "MXN")}
            usd={sumMoneda(cuentas, "USD")}
            eur={sumMoneda(cuentas, "EUR")}
            loading={loading}
            icon={<Wallet className="size-4 text-success" aria-hidden="true" />}
          />
          <MonedaTile
            label="Por cobrar 30 d"
            mxn={z0(flujo?.por_cobrar_mxn)}
            usd={z0(flujo?.por_cobrar_usd)}
            eur={z0(flujo?.por_cobrar_eur)}
            loading={loading}
            icon={<TrendingUp className="size-4 text-success" aria-hidden="true" />}
          />
          <MonedaTile
            label="Por pagar 30 d"
            mxn={z0(flujo?.por_pagar_mxn)}
            usd={z0(flujo?.por_pagar_usd)}
            eur={z0(flujo?.por_pagar_eur)}
            loading={loading}
            icon={<TrendingDown className="size-4 text-destructive" aria-hidden="true" />}
          />
        </div>

        <div>
          <p className="text-body-sm font-medium text-muted-foreground mb-2">
            Top 10 facturas proveedor próximas a pagar
          </p>
          {loading ? (
            <ListSkeleton rows={4} />
          ) : cxpPorPagar.length === 0 ? (
            <EmptyStateInline icon={PartyPopper} message="Nada por pagar" className="py-4" />
          ) : (
            <ul className="divide-y rounded-md border">
              {cxpPorPagar.map((f) => <CxpProximaRow key={f.id} f={f} />)}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

function CxpProximaRow({ f }: { f: CxpItem }) {
  const to = f.embarque_id ? `/embarques/${f.embarque_id}` : "/compras/facturas";
  return (
    <DrilldownRow
      as="li"
      href={to}
      ariaLabel={`Abrir ${f.embarque_id ? "embarque" : "CxP"} ${f.folio_proveedor}`}
      className="px-3 py-2.5 min-h-11 text-body flex flex-wrap sm:flex-nowrap items-center gap-2 sm:gap-3 hover:bg-muted/50 transition-colors"
    >
      <div className="min-w-0 flex-1">
        <p className="font-mono font-medium truncate">{f.folio_proveedor || "—"}</p>
        <p className="text-body-sm text-muted-foreground truncate">{f.proveedor_nombre}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className="text-body tabular-nums font-semibold whitespace-nowrap">
          {formatCurrency(f.saldo, f.moneda)}
        </span>
        <span className="text-label text-muted-foreground sm:w-20 text-right whitespace-nowrap">
          {f.fecha_vencimiento ? formatFechaEs(f.fecha_vencimiento, { day: "2-digit", month: "short" }) : "—"}
        </span>
        <ChevronRight className="size-4 text-muted-foreground shrink-0" aria-hidden="true" />
      </div>
    </DrilldownRow>
  );
}

function MonedaTile({
  label,
  mxn,
  usd,
  eur,
  loading,
  icon,
}: {
  label: string;
  mxn: number;
  usd: number;
  eur: number;
  loading: boolean;
  icon: React.ReactNode;
}) {
  return (
    <div className="rounded-md border p-3">
      <div className="flex items-center gap-2 text-body-sm text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      {loading ? (
        <Skeleton className="h-6 w-24 mt-1" />
      ) : (
        <>
          <p className="text-kpi tabular-nums mt-1">
            {formatCurrency(mxn, "MXN")}
          </p>
          {usd > 0 && (
            <p className="text-body-sm text-muted-foreground tabular-nums">
              + {formatCurrency(usd, "USD")}
            </p>
          )}
          {eur > 0 && (
            <p className="text-body-sm text-muted-foreground tabular-nums">
              + {formatCurrency(eur, "EUR")}
            </p>
          )}
        </>
      )}
    </div>
  );
}
