/**
 * Resumen de conciliación (FIX C3c): conteos y montos pendientes calculados en
 * el servidor sobre TODOS los movimientos de la cuenta, no sólo los visibles.
 */
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatFechaLarga } from "@/lib/formatters/dates";
import type { CierrePdf } from "../hooks/useCierrePdf";
import type { ConciliacionResumen } from "@/features/tesoreria/services";

interface Props {
  resumen?: ConciliacionResumen;
  moneda: string;
  isLoading: boolean;
  isError: boolean;
  retrying: boolean;
  onRetry: () => void;
  /** Saldo actual de la cuenta (saldo inicial + abonos - cargos). */
  saldo?: number;
  cierrePdf?: CierrePdf;
  directos?: readonly { cargo: number | null }[];
}

export function ResumenConciliacionCards({ resumen, moneda, isLoading, isError, retrying, onRetry, saldo, cierrePdf, directos = [] }: Props) {
  if (isError) {
    return (
      <ErrorStateInline
        title="No se pudo consultar el resumen"
        message="Puedes seguir revisando los movimientos de la cuenta mientras reintentas las cifras."
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  }

  const items: Array<{ label: string; valor: string; tone?: string }> = resumen
    ? [
        { label: "Movimientos", valor: String(resumen.total_movimientos) },
        { label: "Sin pago asociado", valor: String(resumen.pendientes), tone: "text-warning" },
        { label: "Registrados o vinculados", valor: String(resumen.conciliados) },
        { label: "Ignorados", valor: String(resumen.ignorados) },
        { label: "Cargos sin pago", valor: formatCurrency(resumen.cargos_pendientes, moneda) },
        { label: "Abonos sin pago", valor: formatCurrency(resumen.abonos_pendientes, moneda) },
      ]
    : [];

  return (
    <Card>
      <CardContent density="compact" className="space-y-4">
        <div className="grid gap-3 border-b pb-3 sm:grid-cols-2">
          <div>
            <p className="text-body-sm text-muted-foreground">Saldo actual del auxiliar · Todos los periodos</p>
            <p className={`text-kpi tabular-nums ${saldo !== undefined && saldo < 0 ? "text-destructive" : ""}`}>
              {saldo === undefined ? "—" : formatCurrency(saldo, moneda)}
            </p>
          </div>
          {cierrePdf && <div className="sm:border-l sm:pl-4">
            <p className="text-body-sm text-muted-foreground">Cierre del PDF · {formatFechaLarga(
              cierrePdf.fecha, { month: "long", year: "numeric" }, false,
            )}</p>
            <p className="text-kpi tabular-nums">{formatCurrency(cierrePdf.saldo, moneda)}</p>
          </div>}
        </div>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-6" aria-busy={isLoading}>
          {isLoading || !resumen
            ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)
            : items.map((it) => (
                <div key={it.label}>
                  <p className="text-overline text-muted-foreground">{it.label}</p>
                  <p className={`mt-1 text-kpi tabular-nums ${it.tone ?? ""}`}>{it.valor}</p>
                </div>
              ))}
        </div>
      </CardContent>
      {!!directos.length && (
        <p className="border-t px-4 py-3 text-body-sm">
          <strong>Cargos directos del estado revisado · {directos.length} · {formatCurrency(
            directos.reduce((s, m) => s + Math.round(Number(m.cargo) * 100), 0) / 100, moneda,
          )}</strong>
          {" "}Incluidos en cargos sin pago. Revisa la comisión o el IVA con Contabilidad.
        </p>
      )}
    </Card>
  );
}
