import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSearch } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import PaginationControls from "@/components/shared/PaginationControls";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/formatters";
import { bridge, label, metrics, money } from "./bridge";
import { EventDetail } from "./EventDetail";
import { bridgeKeys } from "./queryKeys";

const PAGE_SIZE = 50;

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
  const [page, setPage] = useState(0);
  const query = useQuery({
    queryKey: bridgeKeys.journal(org, period, metric, page),
    queryFn: () => bridge<JournalLine[]>(org, "reconciliation", { period, metric, page }),
    retry: false,
  });
  const rows = query.data;
  if (query.error) {
    return (
      <ErrorStateInline
        title="No se pudo consultar el auxiliar"
        message={query.error.message}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  if (!rows) return <CardSkeleton lines={4} />;
  const hasMore = rows.length > PAGE_SIZE;
  const totalPages = hasMore ? page + 2 : page + 1;

  return (
    <Card>
      <CardContent className="p-0">
        <div className="p-4 border-b">
          <SectionHeading as="h3" variant="subsection">
            {metric === "origin" ? "Envíos sin acuse en LibreCarga" : metric === "exceptions"
              ? "Pendientes de revisión en LibrePaq"
              : "Auxiliar de LibrePaq · " + metrics[metric]}
          </SectionHeading>
        </div>
        {!rows.length ? (
          <EmptyStateInline icon={FileSearch} message="Sin registros para esta consulta." />
        ) : (
          <div className="divide-y">
            {rows.slice(0, PAGE_SIZE).map((line, i) => (
              <JournalEntry key={(line.event_id ?? "") + "-" + page + "-" + i} org={org} line={line} />
            ))}
          </div>
        )}
        <PaginationControls
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          hideWhenSinglePage
        />
      </CardContent>
    </Card>
  );
}

function JournalEntry({ org, line }: { org: string; line: JournalLine }) {
  const [open, setOpen] = useState(false);
  return (
    <article className="space-y-1 break-words p-4 text-body-sm">
      <strong className="font-medium">
        {line.day ? formatDate(line.day) : ""} {line.kind ? label(line.kind) : line.code} · {line.reference} {line.shipment}
      </strong>
      {line.amount != null && <p className="tabular-nums font-medium">{money(line.amount)}</p>}
      {line.status && <p className="text-muted-foreground">{label(line.status)}{line.reason ? ` · ${line.reason}` : ""}</p>}
      {line.uuid && (
        <p className="text-label font-mono text-muted-foreground">
          {/^EXT-LC-[A-F0-9]{64}$/.test(line.uuid) ? "Documento extranjero sin CFDI" : `UUID ${line.uuid}`}
        </p>
      )}
      {line.poliza_id && <p className="text-label font-mono text-muted-foreground">Póliza {line.poliza_id}</p>}
      {line.event_id && (
        <button
          className="text-primary hover:underline font-medium"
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
