import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { bridge, label, metrics, money } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField } from "./useBridgeView";
import { EventDetail } from "./BridgePanels";

export type Metric = keyof typeof metrics | "exceptions" | "origin";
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
export function Journal({ org, metric, period }: { org: string; metric: Metric; period: string }) {
  const [page, setPage] = useBridgeField("journal-" + metric + period, 0);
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
    <article className="space-y-1 break-words border-b pb-3 text-body-sm">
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
