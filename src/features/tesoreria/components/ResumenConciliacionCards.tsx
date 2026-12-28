import { useEstadoCuenta } from "../hooks/useEstadoCuenta";
import type { useAlcanceAuxiliar } from "../hooks/useAlcanceAuxiliar";
import type { NaturalezaAuxiliar } from "../domain/alcanceConciliacion";
import type { EstadoFiltroAuxiliar } from "../domain/conciliacionPago";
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
  cuentaId?: string;
  seleccion?: Pick<ReturnType<typeof useAlcanceAuxiliar>, "estado" | "sentido" | "filtrar">;
}

function CierreAuxiliar({ cuenta, cierre, moneda }: { cuenta: string; cierre: CierrePdf; moneda: string }) {
  const desde = cierre.fecha.slice(0, 8) + "01";
  const q = useEstadoCuenta(cuenta, desde, cierre.fecha);
  const saldo = !q.isError && q.data?.moneda === moneda ? q.data.saldo_final : null;
  return <div className="sm:border-l sm:pl-4">
    <p className="text-body-sm text-muted-foreground">Cierre del auxiliar · {formatFechaLarga(
      cierre.fecha, { month: "long", year: "numeric" }, false,
    )}</p>
    <p className="text-kpi tabular-nums">{saldo == null ? "—" : formatCurrency(saldo, moneda)}</p>
    {saldo != null && <p className="text-body-sm tabular-nums">Banco menos auxiliar · {formatCurrency(
      (Math.round(cierre.saldo * 100) - Math.round(saldo * 100)) / 100, moneda,
    )}</p>}
  </div>;
}

interface Item {
  label: string;
  valor: string;
  tone?: string;
  estado: EstadoFiltroAuxiliar;
  sentido?: NaturalezaAuxiliar;
}

function Tarjeta({ it, seleccion }: { it: Item; seleccion: Props["seleccion"] }) {
  const contenido = <>
    <span className="block text-overline text-muted-foreground">{it.label}</span>
    <span className={`mt-1 block text-kpi tabular-nums ${it.tone ?? ""}`}>{it.valor}</span>
  </>;
  if (!seleccion) return <div>{contenido}</div>;
  const activa = it.estado === seleccion.estado && (it.sentido ?? "ambos") === seleccion.sentido;
  return <button type="button" aria-label={it.label + " " + it.valor} aria-pressed={activa}
    className="rounded-md border p-2 text-left hover:bg-muted focus-visible:ring-2 aria-pressed:border-primary aria-pressed:bg-muted"
    onClick={() => seleccion.filtrar(it.estado, it.sentido)}>{contenido}</button>;
}

export function ResumenConciliacionCards({ resumen, moneda, isLoading, isError, retrying, onRetry, saldo, cierrePdf, cuentaId, seleccion }: Props) {
  if (isError) {
    return (
      <ErrorStateInline
        title="No se pudo consultar el resumen"
        message="Reintenta la consulta del periodo para comprobar las cifras."
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  }

  const items: Item[] = resumen
    ? [
        { label: "Movimientos", estado: "todos", valor: String(resumen.total_movimientos) },
        { label: "Sin pago asociado", estado: "Pendiente", valor: String(resumen.pendientes), tone: "text-warning" },
        { label: "Registrados o vinculados", estado: "Conciliado", valor: String(resumen.conciliados) },
        { label: "Ignorados", estado: "Ignorado", valor: String(resumen.ignorados) },
        { label: "Cargos sin pago", estado: "Pendiente", sentido: "cargo", valor: formatCurrency(resumen.cargos_pendientes, moneda) },
        { label: "Abonos sin pago", estado: "Pendiente", sentido: "abono", valor: formatCurrency(resumen.abonos_pendientes, moneda) },
      ]
    : [];

  return (
    <Card>
      <CardContent density="compact" className="space-y-4">
        <div className="grid gap-3 border-b pb-3 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <p className="text-body-sm text-muted-foreground">Saldo actual del auxiliar · Desde el saldo inicial</p>
            <p className={`text-kpi tabular-nums ${saldo !== undefined && saldo < 0 ? "text-destructive" : ""}`}>
              {saldo === undefined ? "—" : formatCurrency(saldo, moneda)}
            </p>
          </div>
          {cierrePdf && cuentaId && <CierreAuxiliar cuenta={cuentaId} cierre={cierrePdf} moneda={moneda} />}
          {cierrePdf && <div className="sm:border-l sm:pl-4">
            <p className="text-body-sm text-muted-foreground">Cierre del PDF · {formatFechaLarga(
              cierrePdf.fecha, { month: "long", year: "numeric" }, false,
            )}</p>
            <p className="text-kpi tabular-nums">{formatCurrency(cierrePdf.saldo, moneda)}</p>
            {cierrePdf.lineas != null && <p className="text-body-sm">{cierrePdf.lineas} líneas del PDF verificado</p>}
          </div>}
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4" aria-busy={isLoading}>
          {isLoading || !resumen
            ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)
            : items.map(it => <Tarjeta key={it.label} it={it} seleccion={seleccion} />)}
        </div>
      </CardContent>
    </Card>
  );
}

export function CargosDirectosLista({ directos, moneda }: {
  directos: readonly { cargo: number | null }[]; moneda: string;
}) {
  if (!directos.length) return null;
  const centavos = directos.reduce((s, m) => s + Math.round(Number(m.cargo) * 100), 0);
  return (
    <p className="rounded-md border bg-muted/40 px-4 py-3 text-body-sm">
      <strong>Cargos directos en esta lista · {directos.length} · {formatCurrency(centavos / 100, moneda)}</strong>
      {" "}Incluidos en cargos sin pago. Revisa la comisión o el IVA con Contabilidad.
    </p>
  );
}
