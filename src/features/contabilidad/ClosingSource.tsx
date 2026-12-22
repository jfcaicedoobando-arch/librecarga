import { SectionHeading } from "@/components/shared/SectionHeading";
import { useBridgeField } from "./useBridgeView";
import { Link } from "react-router";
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
  issue: string | null; value: number | null; shipmentId: string | null; shipmentIds?: string[];
  ledger?: { amount: number | null; polizas: string[] } | null;
};
type Sources = { rows: Line[]; pageSize: number; count: number };

function Links({ line }: { line: Line }) {
  const source = esUuid(line.source) ? line.source : null;
  const shipments = line.shipmentIds?.length ? line.shipmentIds : [line.shipmentId];
  return (
    <div className="flex flex-wrap gap-3 text-primary underline">
      {line.event_id && esUuid(line.event_id) &&
        <Link to={`/contabilidad/librepaq?evento=${line.event_id}`}>Ver envío</Link>}
      {source && line.kind === "sale" && <Link to={`/facturacion/${source}`}>Abrir factura</Link>}
      {source && line.kind === "purchase" && <Link to={`/compras/facturas/${source}`}>Abrir compra</Link>}
      {shipments.map((id, i) => id && esUuid(id) && (
        <Link key={id} to={`/embarques/${id}`}>Abrir expediente {shipments.length > 1 ? i+1 : ""}</Link>
      ))}
    </div>
  );
}

function Amounts({ line, cross }: { line: Line; cross: boolean }) {
  const booked = line.ledger?.amount ?? null;
  const delta = difference(line.value, booked);
  return <>
    <p>LibreCarga {money(line.value)}
      {cross && <> · LibrePaq {money(booked)} · Diferencia {money(delta)}</>}
    </p>
    {cross && booked === null && <p>Sin correspondencia contable comprobada.</p>}
    {line.ledger?.polizas.map(id => <p key={id}>Póliza {id}</p>)}
  </>;
}

export function ClosingSource({ org, period, metric }: { org: string; period: string; metric: MetricKey | "missing" }) {
  const [page, setPage] = useBridgeField("origin-" + metric + period, 0);
  const { data, error, refetch } = useQuery({
    queryKey: bridgeKeys.closingSource(org, period, metric, page),
    queryFn: () => bridge<Sources>(org, "closing-detail", { period, metric, page }),
    retry: false,
  });
  if (error) return <p role="alert">{error.message} <Button variant="outline" onClick={() => refetch()}>Reintentar origen</Button></p>;
  if (!data) return <p role="status">Consultando orígenes…</p>;
  const cross = metric === "revenue" || metric === "costs";
  const heading = metric === "missing" ? "Fuentes por verificar" : "Auxiliar de LibreCarga · " + metrics[metric];
  return (
    <section aria-label={heading} className="min-w-0 space-y-2 rounded-md border p-3 text-sm [overflow-wrap:anywhere]">
      <SectionHeading as="h3">{heading} ({data.count})</SectionHeading>
      {cross && <p>El cruce usa el documento de origen. Consulta el otro auxiliar para identificar pólizas sin origen vinculado.</p>}
      {!data.rows.length && <p>Sin fuentes en esta página.</p>}
      {data.rows.map((line, i) => (
        <article key={line.source + "-" + i} className="space-y-1 border-b py-2">
          <strong>{line.date} · {label(line.kind)} · {line.reference}</strong>
          {line.issue && <p>{issues[line.issue] || "Comprobar el origen"}</p>}
          {metric !== "missing" && <Amounts line={line} cross={cross} />}
          <Links line={line} />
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
