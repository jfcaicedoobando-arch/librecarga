import { bridgeKeys } from "./queryKeys";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { Input } from "@/components/ui/input";
import { todayLocalISO } from "@/lib/date/today";
import { bridge, type Comparison, difference, label, metricKeys, metrics, money } from "./bridge";

import { EventDetail } from "./BridgePanels";
export function Reconciliation({ org }: { org: string }) {
  const cache = useQueryClient();
  const [period, setPeriod] = useState(todayLocalISO());
  const [metric, setMetric] = useState<Metric>("exceptions");
  const result = useQuery({
    queryKey: bridgeKeys.comparison(org, period),
    enabled: Boolean(period),
    retry: false,
    queryFn: () => bridge<Comparison>(org, "reconciliation", { period }),
  });
  return (
    <section className="space-y-4">
      <label className="block max-w-xs">
        Saldo al cierre del día
        <Input
          aria-label="Saldo al cierre del día"
          type="date"
          value={period}
          max={todayLocalISO()}
          onChange={(e) => setPeriod(e.target.value)}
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
      {result.data && (
        <DetailTable
          className="text-right text-sm tabular-nums [&_td]:px-3"
          caption={`Conciliación de saldos en pesos al ${period}`}
          header={
            <>
              <DetailTableHead scope="col">Concepto</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibreCarga</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">LibrePaq</DetailTableHead>
              <DetailTableHead scope="col" className="text-right">Diferencia</DetailTableHead>
            </>
          }
        >
          {metricKeys.map((key) => {
            const left = result.data.expected[key], right = result.data.actual[key];
            const delta = difference(left, right);
            return (
              <DetailTableRow key={key}>
                <th scope="row" className="p-3 text-left">
                  <button
                    type="button"
                    className="text-primary underline"
                    aria-pressed={metric === key}
                    onClick={() => setMetric(key)}
                  >
                    {metrics[key]}
                  </button>
                </th>
                <td>{money(left)}</td>
                <td>{money(right)}</td>
                <td className={delta !== 0 ? "text-destructive font-semibold" : ""}>{money(delta)}</td>
              </DetailTableRow>
            );
          })}
        </DetailTable>
      )}
      <p className="text-sm text-muted-foreground">
        Diferencia en pesos entre LibreCarga y LibrePaq. La cartera y los bancos son acumulados. N/D indica que
        falta información para calcular el saldo.
      </p>
      <Button variant="outline" onClick={() => setMetric("exceptions")}>Revisar pendientes de cierre</Button>
      {result.data && <Journal key={period + metric} org={org} metric={metric} period={period} />}
    </section>
  );
}
type Metric = keyof typeof metrics | "exceptions";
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
        {metric === "exceptions"
          ? "Pendientes de revisión en LibrePaq"
          : "Auxiliar de LibrePaq · " + metrics[metric]}
      </SectionHeading>
      {!rows.length && <p>Sin registros para esta consulta.</p>}
      {rows.slice(0, 50).map((line, i) => <JournalEntry key={page + "-" + i} org={org} line={line} />)}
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
