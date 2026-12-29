import type { ReactNode } from "react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useEstadoCuenta } from "../hooks/useEstadoCuenta";
import type { useAlcanceAuxiliar } from "../hooks/useAlcanceAuxiliar";
import type { NaturalezaAuxiliar } from "../domain/alcanceConciliacion";
import type { EstadoFiltroAuxiliar } from "../domain/conciliacionPago";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatCurrency } from "@/lib/formatters/numbers";
import { formatDate } from "@/lib/formatters/dates";
import type { CierrePdf } from "../hooks/useCierrePdf";
import type { ConciliacionResumen } from "@/features/tesoreria/services";

export function AsociacionPagos({ enTraspaso, children }: { enTraspaso: boolean; children: ReactNode }) {
  return (
    <details open={!enTraspaso} className="space-y-3">
      <summary className="cursor-pointer py-2 font-medium" hidden={!enTraspaso}>Asociación a pagos</summary>
      {!enTraspaso && <SectionHeading description="Selecciona una cifra para ver los movimientos que incluye. El vínculo al PDF se revisa por separado.">Asociación a pagos</SectionHeading>}
      {children}
    </details>
  );
}

interface Props {
  resumen?: ConciliacionResumen;
  moneda: string;
  isLoading: boolean;
  isError: boolean;
  retrying: boolean;
  onRetry: () => void;
  /** Saldo actual de la cuenta (saldo inicial + abonos - cargos). */
  saldo?: number;
  apertura?: string | null;
  actualizandoSaldo?: boolean;
  cierrePdf?: CierrePdf;
  cuentaId?: string;
  seleccion?: Pick<ReturnType<typeof useAlcanceAuxiliar>, "estado" | "sentido" | "filtrar">;
}

function CierreAuxiliar({ cuenta, cierre, moneda, pendientes }: {
  cuenta: string; cierre: CierrePdf; moneda: string; pendientes?: number;
}) {
  const desde = cierre.fecha.slice(0, 8) + "01";
  const q = useEstadoCuenta(cuenta, desde, cierre.fecha);
  const saldo = !q.isFetching && !q.isError && q.data?.moneda === moneda ? q.data.saldo_final : null;
  const diferencia = saldo == null ? null : (Math.round(cierre.saldo * 100) - Math.round(saldo * 100)) / 100;
  return <>
    <div aria-busy={q.isFetching}>
      <p className="text-body-sm text-muted-foreground">Cierre del auxiliar</p>
      {saldo == null
        ? <p className="text-body-sm">{q.isFetching ? "Actualizando cierre…" : "Cierre no disponible"}</p>
        : <p className="text-kpi tabular-nums">{formatCurrency(saldo, moneda)}</p>}
    </div>
    {diferencia != null && <div>
      <p className="text-body-sm text-muted-foreground">Diferencia al cierre</p>
      <p className={`text-kpi tabular-nums ${diferencia !== 0 ? "text-warning" : ""}`}>{formatCurrency(diferencia, moneda)}</p>
      <p className="text-body-sm">{diferencia === 0 ? "Los cierres coinciden" : "Banco menos auxiliar"}</p>
      {diferencia !== 0 && pendientes === 0 && <p className="text-body-sm">
        Hay 0 movimientos sin pago asociado y los saldos aún difieren.
      </p>}
    </div>}
  </>;
}

function Saldos({ saldo, actualizandoSaldo, apertura, cierrePdf, cuentaId, moneda, resumen, isLoading, retrying }: Props) {
  return <div className="space-y-3 border-b pb-3 [overflow-wrap:anywhere]">
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" aria-busy={actualizandoSaldo}>
      <p className="font-medium">Saldo actual del auxiliar</p>
      {actualizandoSaldo ? <p role="status">Actualizando saldo…</p> : (
        <p className={`text-kpi tabular-nums ${saldo != null && saldo < 0 ? "text-destructive" : ""}`}>
          {saldo == null ? "—" : formatCurrency(saldo, moneda)}
        </p>
      )}
      <p className="text-body-sm text-muted-foreground">
        {apertura ? `Acumulado desde el ${formatDate(apertura)}` : "Acumulado desde la apertura"}
      </p>
    </div>
    {cierrePdf && <div className="space-y-2 rounded-md bg-muted/40 p-3">
      <p className="font-medium">Saldos al <time dateTime={cierrePdf.fecha}>{formatDate(cierrePdf.fecha)}</time></p>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        <div>
          <p className="text-body-sm text-muted-foreground">Cierre del PDF</p>
          <p className="text-kpi tabular-nums">{formatCurrency(cierrePdf.saldo, moneda)}</p>
          {cierrePdf.lineas != null && <p className="text-body-sm">
            {cierrePdf.lineas} {cierrePdf.lineas === 1 ? "línea" : "líneas"} del PDF verificado
          </p>}
        </div>
        {cuentaId && <CierreAuxiliar cuenta={cuentaId} cierre={cierrePdf} moneda={moneda}
          pendientes={isLoading || retrying ? undefined : resumen?.pendientes} />}
      </div>
    </div>}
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
    className="border-l-2 border-transparent p-2 text-left hover:bg-muted focus-visible:ring-2 aria-pressed:border-primary aria-pressed:bg-muted"
    onClick={() => seleccion.filtrar(it.estado, it.sentido)}>{contenido}</button>;
}

export function ResumenConciliacionCards(props: Props) {
  const { resumen, moneda, isLoading, isError, retrying, onRetry, seleccion } = props;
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
        { label: "Sin pago asociado", estado: "Pendiente", valor: String(resumen.pendientes), tone: resumen.pendientes ? "text-warning" : "" },
        { label: "Registrados o vinculados", estado: "Conciliado", valor: String(resumen.conciliados) },
        { label: "Ignorados", estado: "Ignorado", valor: String(resumen.ignorados) },
        { label: "Cargos sin pago", estado: "Pendiente", sentido: "cargo", valor: formatCurrency(resumen.cargos_pendientes, moneda) },
        { label: "Abonos sin pago", estado: "Pendiente", sentido: "abono", valor: formatCurrency(resumen.abonos_pendientes, moneda) },
      ]
    : [];

  return (
    <section className="lc-workspace space-y-4" aria-label="Saldos y filtros del auxiliar">
        <Saldos {...props} />
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,180px),1fr))] gap-2"
          role="group" aria-label="Movimientos del periodo seleccionado" aria-busy={isLoading || retrying}>
          {isLoading || !resumen
            ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)
            : items.map(it => <Tarjeta key={it.label} it={it} seleccion={seleccion} />)}
        </div>
    </section>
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
