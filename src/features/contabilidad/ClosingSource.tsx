import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { BridgeQueryFeedback } from "./BridgeQueryFeedback";
import { CardSkeleton } from "@/components/shared/skeletons";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { useBridgeField, usePilotBankStart } from "./useBridgeView";
import { Link } from "react-router";
import { ROUTES } from "@/constants/routes";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { esUuid } from "@/lib/esUuid";
import { bridgeKeys } from "./queryKeys";
import { bridge, difference, label, metrics, money } from "./bridge";
import type { MetricKey } from "./closing";

const issues: Record<string, string> = {
  not_seeded: "Falta preparar este origen", source_changed: "El origen cambió después del envío",
  in_transit: "En espera del acuse", failed: "Falló la entrega", blocked: "Requiere corrección",
  rejected: "Propuesta rechazada", pending: "Pendiente de revisión", missing_rate: "Sin paridad verificada",
  duplicate: "Revisar posible duplicado", incomplete: "Faltan datos del origen",
  cancelled: "Verificar cancelación", missing_source: "No se localizó el origen",
};
type Line = {
  event_id: string | null; source: string; reference: string; date: string; kind: string;
  currency?: string; nominal?: number | null; rate?: number | null;
  issue: string | null; value: number | null; shipmentId: string | null; shipmentIds?: string[];
  ledger?: { amount: number | null; polizas: string[] } | null;
};
type Sources = { rows: Line[]; pageSize: number; count: number };

function Links({ line, bank }: { line: Line; bank: boolean }) {
  const source = esUuid(line.source) ? line.source : null;
  const shipments = line.shipmentIds?.length ? line.shipmentIds : [line.shipmentId];
  return (
    <div className="flex flex-wrap gap-3 text-primary underline">
      {line.event_id && esUuid(line.event_id) &&
        <Link to={`/contabilidad/librepaq?evento=${line.event_id}`}>{bank ? "Ver apertura bancaria" : "Ver envío"}</Link>}
      {source && line.kind === "sale" && <Link to={`/facturacion/${source}`}>Abrir factura</Link>}
      {source && line.kind === "purchase" && <Link to={`/compras/facturas/${source}`}>Abrir compra</Link>}
      {shipments.map((id, i) => id && esUuid(id) && (
        <Link key={id} to={`/embarques/${id}`}>Abrir expediente {shipments.length > 1 ? i+1 : ""}</Link>
      ))}
    </div>
  );
}

function BankBalance({ line, period }: { line: Line; period: string }) {
  const account = line.source.startsWith("opening:") ? line.source.slice(8) : null;
  return (
    <>
      <p className="tabular-nums">Saldo en la moneda de la cuenta {line.currency ? money(line.nominal ?? null, line.currency) : "N/D"}
        {line.currency !== "MXN" && <> · TC {line.rate ?? "N/D"}</>}
      </p>
      {esUuid(account) && (
        <Link className="text-primary underline"
          to={ROUTES.TESORERIA_CONCILIACION + "?cuenta=" + account + "&mes=" + period.slice(0, 7)}>
          Revisar {line.reference} en Tesorería
        </Link>
      )}
    </>
  );
}

function Amounts({ line, cross }: { line: Line; cross: boolean }) {
  const booked = line.ledger?.amount ?? null;
  const delta = difference(line.value, booked);
  return <>
    <p className="tabular-nums">LibreCarga {money(line.value)}
      {cross && <> · LibrePaq {money(booked)} · Diferencia {money(delta)}</>}
    </p>
    {cross && booked === null && <p>Sin correspondencia contable comprobada.</p>}
    {line.ledger?.polizas.map(id => <p key={id}>Póliza {id}</p>)}
  </>;
}

export function ClosingSource({ org, period, metric }: { org: string; period: string; metric: MetricKey | "missing" }) {
  const [page, setPage] = useBridgeField("origin-" + metric + period, 0);
  const bank = !!usePilotBankStart() && metric === "banks";
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: bridgeKeys.closingSource(org, period, metric, page),
    queryFn: () => bridge<Sources>(org, "closing-detail", { period, metric, page }),
    retry: false,
  });
  if (error) return <BridgeQueryFeedback error={error} onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data) return <CardSkeleton lines={4} showHeader={false} />;
  const cross = metric === "revenue" || metric === "costs";
  const heading = metric === "missing" ? "Fuentes por verificar" : "Auxiliar de LibreCarga · " + metrics[metric];
  return (
    <section aria-label={heading} className="min-w-0 space-y-2 rounded-md border p-3 text-body-sm [overflow-wrap:anywhere]">
      <SectionHeading as="h3">{heading} ({data.count})</SectionHeading>
      {cross && <p>El cruce usa el documento de origen. Consulta el otro auxiliar para identificar pólizas sin origen vinculado.</p>}
      {bank && <p>
        Este saldo incluye los movimientos con baja posterior al {period}. El auxiliar vigente de Tesorería
        ya los excluye. Coteja las fechas de baja y el estado bancario antes de proponer un ajuste.
      </p>}
      {!data.rows.length && <EmptyStateInline message="Sin fuentes en esta página." />}
      {data.rows.map((line, i) => (
        <article key={line.source + "-" + i} className="space-y-1 border-b py-2">
          <strong>{line.date} · {bank ? "Saldo al cierre" : label(line.kind)} · {line.reference}</strong>
          {line.issue && <p>{issues[line.issue] || "Comprobar el origen"}</p>}
          {bank && <BankBalance line={line} period={period} />}
          {metric !== "missing" && <Amounts line={line} cross={cross} />}
          <Links line={line} bank={bank} />
        </article>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={!page} onClick={() => setPage(page-1)}>Orígenes anteriores</Button>
        <Button size="sm" variant="outline" disabled={(page+1)*data.pageSize >= data.count}
          onClick={() => setPage(page+1)}>Más orígenes</Button>
      </div>
    </section>
  );
}
