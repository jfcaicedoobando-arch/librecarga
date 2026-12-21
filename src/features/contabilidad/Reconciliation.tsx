import { bridgeKeys } from "./queryKeys";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { Input } from "@/components/ui/input";
import { todayLocalISO } from "@/lib/date/today";
import { bridge, type Comparison, label, metricKeys, metrics, money } from "./bridge";
import { compareMetric } from "./closing";
import { ClosingSummary } from "./ClosingSummary";
import { ClosingSource } from "./ClosingSource";

import { EventDetail } from "./BridgePanels";
export function Reconciliation({ org, cutoff }: { org: string; cutoff?: string }) {
  const cache = useQueryClient();
  const [period, setPeriod] = useState(todayLocalISO());
  const [metric, setMetric] = useState<Metric | "missing">("exceptions");
  const result = useQuery({
    queryKey: bridgeKeys.comparison(org, period),
    enabled: Boolean(period),
    retry: false,
    queryFn: () => bridge<Comparison>(org, "reconciliation", { period, monthly: true }),
  });
  return (
    <section className="space-y-4">
      <label className="block max-w-xs">
        Saldo al cierre del día
        <Input
          aria-label="Saldo al cierre del día"
          type="date"
          value={period}
          min={cutoff}
          max={todayLocalISO()}
          onChange={(e) => { setPeriod(e.target.value); setMetric("exceptions"); }}
        />
      </label>
      <Button
        disabled={result.isFetching || !period}
        variant="outline"
        onClick={() => void cache.invalidateQueries({ queryKey: bridgeKeys.comparison(org, period) })}
      >
        Actualizar saldos
      </Button>
      {result.error && <p role="alert">{result.error.message}</p>}
      {result.isLoading && <p role="status">Calculando saldos y cobertura…</p>}
      {!result.error && result.data && <ComparisonPanel key={period} org={org} period={period}
        data={result.data} metric={metric} setMetric={setMetric} />}
    </section>
  );
}

function ComparisonPanel({ org, period, data, metric, setMetric }: {
  org: string; period: string; data: Comparison; metric: Metric | "missing"; setMetric: (next: Metric | "missing") => void;
}) {
  return (
    <>
      <ClosingSummary org={org} period={period} data={data}
        onMissing={() => setMetric("missing")} onPending={() => setMetric("exceptions")} />
      {!!data.originPending && (
        <div role="status" className="space-y-2 rounded-md border border-warning/60 p-3 text-sm">
          <p className="font-semibold">Envíos sin acuse en LibreCarga ({data.originPending})</p>
          <p>Revisa la cola antes del cierre, incluso si los saldos coinciden. Un envío en tránsito puede estar en revisión en LibrePaq.</p>
          <Button variant="outline" onClick={() => setMetric("origin")}>Ver envíos sin acuse</Button>
        </div>
      )}
        <DetailTable
          className="text-right text-sm tabular-nums sm:[&_td]:px-3 max-sm:block max-sm:[&_thead]:sr-only max-sm:[&_tbody]:block"
          caption={`Conciliación de saldos en pesos al ${period}`}
          header={
            <>
              <DetailTableHead scope="col">Concepto</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibreCarga</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibrePaq</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">Diferencia</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">Estado</DetailTableHead>
            </>
          }
        >
          {metricKeys.map((key) => {
            const { right, delta, label: state } = compareMetric(data, key);
            return (
              <DetailTableRow key={key} className="max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:gap-2 max-sm:py-3 max-sm:[&_td]:break-words">
                <th scope="row" className="text-left sm:p-3">
                  <button
                    type="button"
                    className="text-primary underline"
                    aria-pressed={metric === key}
                    onClick={() => setMetric(key)}
                  >
                    {metrics[key]}
                  </button>
                </th>
                <td className="max-sm:text-left">
                  <span className="block text-xs text-muted-foreground sm:hidden" aria-hidden>LibreCarga</span>
                  {money(data.expected[key])}
                </td>
                <td>
                  <span className="block text-xs text-muted-foreground sm:hidden" aria-hidden>LibrePaq</span>
                  {money(right)}
                </td>
                <td className="max-sm:col-start-2 max-sm:row-start-1">
                  <span className="block text-xs text-muted-foreground sm:hidden" aria-hidden>Diferencia</span>
                  <span className={delta != null && delta !== 0 ? "text-destructive font-semibold" : ""}>{money(delta)}</span>
                </td>
                <td className="max-sm:col-span-2">{state}</td>
              </DetailTableRow>
            );
          })}
        </DetailTable>
      <p className="text-sm text-muted-foreground">
        Diferencia en pesos de LibreCarga menos LibrePaq. La cartera y los bancos son acumulados.
        N/D indica que falta información. Selecciona un concepto para investigar sus movimientos.
      </p>
      <Button variant="outline" onClick={() => setMetric("exceptions")}>Revisar pendientes de cierre</Button>
      <div className={data.closing && metric !== "exceptions" && metric !== "origin" && metric !== "missing"
        ? "grid items-start gap-3 xl:grid-cols-2"
        : "grid gap-3"}>
        {data.closing && metric !== "exceptions" && metric !== "origin" &&
          <ClosingSource key={metric} org={org} metric={metric} period={period} />}
        {metric !== "missing" && <Journal key={period + metric} org={org} metric={metric} period={period} />}
      </div>
    </>
  );
}
type Metric = keyof typeof metrics | "exceptions" | "origin";
interface JournalLine {
  code?: string;
  amount?: number;
  event_id?: string;
  poliza_id?: string;
  day?: string;
  reference?: string;
  kind?: string;
  uuid?: string;
  reason?: string;
  status?: string;
  shipment?: string;
}
function Journal({ org, metric, period }: { org: string; metric: Metric; period: string }) {
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: bridgeKeys.journal(org, period, metric, page),
    queryFn: () => bridge<JournalLine[]>(org, "reconciliation", { period, metric, page }),
    retry: false,
  });
  const rows = query.data;
  if (query.error) {
    return (
      <div className="space-y-2">
        <p role="alert">{query.error.message}</p>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Reintentar auxiliar
        </Button>
      </div>
    );
  }
  if (!rows) return <p role="status">Cargando detalle…</p>;
  return (
    <div className="space-y-3">
      <SectionHeading as="h3" variant="subsection">
        {metric === "origin" ? "Envíos sin acuse en LibreCarga" : metric === "exceptions"
          ? "Pendientes de revisión en LibrePaq"
          : "Auxiliar de LibrePaq · " + metrics[metric]}
      </SectionHeading>
      {!rows.length && <p>Sin registros para esta consulta.</p>}
      {rows.slice(0, 50).map((line, i) => <JournalEntry key={line.event_id + "-" + page + "-" + i} org={org} line={line} />)}
      <div className="flex gap-2">
        <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Anteriores</Button>
        <Button variant="outline" disabled={rows.length <= 50} onClick={() => setPage(page + 1)}>
          Siguientes
        </Button>
      </div>
    </div>
  );
}
function JournalEntry({ org, line }: { org: string; line: JournalLine }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="space-y-1 break-words border-b pb-3 text-sm">
      <strong>{line.day} {line.kind ? label(line.kind) : line.code} · {line.reference} {line.shipment}</strong>
      {line.amount != null && <p>{money(line.amount)}</p>}
      {line.status && <p>{label(line.status)} · {line.reason}</p>}
      {line.uuid && (
        <p>{/^EXT-LC-[A-F0-9]{64}$/.test(line.uuid) ? "Documento extranjero sin CFDI" : `UUID ${line.uuid}`}</p>
      )}
      {line.poliza_id && <p>Póliza {line.poliza_id}</p>}
      {line.event_id && (
        <button
          className="text-primary underline"
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? "Ocultar origen" : "Ver movimiento de LibreCarga"}
        </button>
      )}
      {open && line.event_id && <EventDetail org={org} id={line.event_id} />}
    </article>
  );
}
