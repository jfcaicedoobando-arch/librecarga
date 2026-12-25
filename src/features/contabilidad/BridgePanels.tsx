import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, ListChecks, RefreshCw } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { DetailTable, DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/formatters";
import { bridge, type Catalog, label, money, type Operation } from "./bridge";
import { EventDetail } from "./EventDetail";
import { bridgeKeys } from "./queryKeys";

export { EventDetail } from "./EventDetail";

function operationBadgeVariant(status: string): BadgeProps["variant"] {
  if (status === "approved" || status === "linked") return "success";
  if (status === "rejected" || status === "failed") return "destructive";
  if (status === "blocked" || status === "retry") return "warning";
  if (status === "sending" || status === "pending") return "info";
  return "neutral";
}

export function Equivalences({ org }: { org: string }) {
  const catalog = useQuery({
    queryKey: bridgeKeys.catalogs(org),
    queryFn: () => bridge<Catalog>(org, "catalogs"),
    retry: false,
  });
  if (catalog.error) {
    return (
      <ErrorStateInline
        title="No se pudieron consultar las equivalencias"
        message={catalog.error.message}
        onRetry={() => void catalog.refetch()}
        retrying={catalog.isFetching}
      />
    );
  }
  if (!catalog.data) return <CardSkeleton lines={5} />;
  const { accounts, segments, parties, mappings } = catalog.data;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ArrowLeftRight className="size-4 text-accent" aria-hidden />
          Equivalencias contables
        </CardTitle>
        <CardDescription>
          <span className="tabular-nums">{accounts.length} cuentas afectables · {parties.length} terceros · {segments.length} segmentos.</span>{" "}
          El contador configura las equivalencias en LibrePaq, dentro de Integraciones → LibreCarga.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {!mappings.length ? (
          <EmptyStateInline
            icon={ArrowLeftRight}
            message="Falta configurar equivalencias."
            hint="El contador debe asignar los destinos contables desde LibrePaq."
          />
        ) : (
          <div className="overflow-x-auto">
            <DetailTable
              caption="Equivalencias entre conceptos de LibreCarga y cuentas de LibrePaq"
              header={
                <>
                  <DetailTableHead scope="col">Concepto origen</DetailTableHead>
                  <DetailTableHead scope="col">Destino en LibrePaq</DetailTableHead>
                </>
              }
            >
              {mappings.map((row) => {
                const target = row.account_id
                  ? accounts.find((a) => a.id === row.account_id)
                  : segments.find((s) => s.id === row.segment_id);
                return (
                  <DetailTableRow key={row.key}>
                    <td className="px-4 py-3 text-body-sm font-mono break-all">{row.key}</td>
                    <td className="px-4 py-3 text-body-sm">
                      {target ? `${target.code} · ${target.name}` : <Badge variant="warning">Revisar destino</Badge>}
                    </td>
                  </DetailTableRow>
                );
              })}
            </DetailTable>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function Movements(
  { org, events, busy, retry }: { org: string; events: Operation[]; busy: boolean; retry: (id: string) => void },
) {
  const [selected, setSelected] = useState("");
  if (!events.length) {
    return (
      <Card>
        <CardContent className="p-0">
          <EmptyStateInline
            icon={ListChecks}
            message="No hay movimientos en esta página."
            hint="Los eventos sincronizados con LibrePaq aparecerán aquí."
          />
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="p-0">
        <ul className="divide-y">
          {events.map((event) => (
            <li key={event.id} className="space-y-2 p-4">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 break-all text-left text-body-sm font-medium text-primary hover:underline"
                  aria-expanded={selected === event.id}
                  onClick={() => setSelected(selected === event.id ? "" : event.id)}
                >
                  {label(event.kind)} · {event.reference || event.source}
                  {event.kind === "rep" && event.origin_state === "active" && event.origin_day && (
                    <> · Alta · {formatDate(event.origin_day)}</>
                  )}
                  {event.origin_state === "cancelled" && (
                    <> · Baja {event.cancelled_on ? formatDate(event.cancelled_on) : "sin fecha confirmada"}</>
                  )}
                  {event.version != null && <span className="sr-only"> · versión {event.version}</span>}
                </button>
                {event.amount && (
                  <span className="text-body-sm font-medium tabular-nums">
                    {money(Number(event.amount), event.currency)}
                  </span>
                )}
                <Badge variant={operationBadgeVariant(event.status)}>{label(event.status)}</Badge>
                {["rejected", "blocked", "retry", "failed"].includes(event.status) && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    loading={busy}
                    onClick={() => retry(event.id)}
                  >
                    {!busy && <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />}
                    Reprocesar
                  </Button>
                )}
              </div>
              {event.reason && <p className="text-body-sm text-muted-foreground">{event.reason}</p>}
              {event.poliza_id && (
                <p className="break-all text-label text-muted-foreground font-mono">
                  {event.origin_state === "cancelled" ? "Póliza de reversión" : "Póliza"} {event.poliza_id}
                </p>
              )}
              {selected === event.id && <EventDetail org={org} id={event.id} />}
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
