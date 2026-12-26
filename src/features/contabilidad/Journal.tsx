import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { CardSkeleton } from "@/components/shared/skeletons";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/formatters";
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
      <ErrorStateInline
        message={query.error.message}
        retryLabel="Reintentar auxiliar"
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (!rows) return <CardSkeleton lines={4} showHeader={false} />;
  return (
    <div className="space-y-3">
      <SectionHeading as="h3" variant="subsection">
        {metric === "origin" ? "Envíos sin acuse en LibreCarga" : metric === "exceptions"
          ? "Pendientes de revisión en LibrePaq"
          : "Auxiliar de LibrePaq · " + metrics[metric]}
      </SectionHeading>
      {!rows.length && <EmptyStateInline message="Sin registros para esta consulta." />}
      {rows.slice(0, 50).map((line, i) => <JournalEntry key={line.event_id + "-" + page + "-" + i} org={org} line={line} />)}
      {(page > 0 || rows.length > 50) && (
        <div className="flex gap-2">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Anteriores</Button>
          <Button variant="outline" disabled={rows.length <= 50} onClick={() => setPage(page + 1)}>
            Siguientes
          </Button>
        </div>
      )}
    </div>
  );
}
function JournalEntry({ org, line }: { org: string; line: JournalLine }) {
  const [open, setOpen] = useState(false);
  const esExt = !!line.uuid && /^EXT-LC-[A-F0-9]{64}$/.test(line.uuid);
  return (
    <article className="space-y-1 break-words border-b pb-3 text-body-sm">
      <strong>{line.day && formatDate(line.day)} {line.kind ? label(line.kind) : line.code} · {line.reference} {line.shipment}</strong>
      {line.amount != null && <p className="tabular-nums">{money(line.amount)}</p>}
      {line.status && <p>{label(line.status)} · {line.reason}</p>}
      {line.uuid && (
        <p className={esExt ? undefined : "font-mono"}>{esExt ? "Documento extranjero sin CFDI" : `UUID ${line.uuid}`}</p>
      )}
      {line.poliza_id && <p className="font-mono">Póliza {line.poliza_id}</p>}
      {line.event_id && (
        <button
          className="inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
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
