import { SectionHeading } from "@/components/shared/SectionHeading";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { bridge, type Closing, type Comparison } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { closingStatus } from "./closing";

type Props = { org: string; period: string; data: Comparison; onMissing: () => void; onPending: () => void };

function Share({ org, period, closing }: { org: string; period: string; closing: Closing }) {
  const cache = useQueryClient();
  const share = useMutation({
    mutationFn: () => bridge<Comparison>(org, "share-close", { period }),
    retry: false,
    onSuccess: async result => {
      const key = bridgeKeys.comparison(org, period);
      await cache.cancelQueries({ queryKey: key, exact: true });
      cache.setQueryData(key, result);
      await cache.invalidateQueries({ queryKey: key, exact: false, refetchType: "active" });
    },
  });
  return (
    <div className="space-y-2 border-t pt-3">
      <p>Al compartir se actualizan los cinco saldos en pesos y los conteos de este día en LibrePaq.
        El contador conserva el control del cierre.</p>
      {closing.sharedAt && <p role="status">
        Último corte compartido · {formatFechaHoraTexto(closing.sharedAt)}
        {closing.stale && " · Desactualizado. Vuelve a compartir el corte."}
      </p>}
      {closing.canShare ? (
        <Button variant="outline" disabled={share.isPending} onClick={() => share.mutate()}>
          {share.isPending ? "Compartiendo…" : "Compartir corte"}
        </Button>
      ) : <p>Para compartir el corte se necesita una conexión activa en ambos ERP.</p>}
      {share.error && <p role="alert" className="text-body-sm text-destructive">{share.error.message}</p>}
    </div>
  );
}

export function ClosingSummary({ org, period, data, onMissing, onPending }: Props) {
  const c = data.closing;
  const status = closingStatus(data, period);
  if (!c) return <p role="status">{status.title}</p>;
  const { pending, blocked, rejected } = c.coverage;
  return (
    <section aria-label="Cobertura del corte" className="space-y-3 rounded-lg border p-4 text-body-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="status"><SectionHeading as="h3">{status.title}</SectionHeading></div>
        <span className="rounded-md bg-muted px-2 py-1">
          {c.yearClosed ? "Ejercicio cerrado" : c.closed ? "Periodo cerrado" : "Periodo abierto"} en LibrePaq
        </span>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-1">
          <strong>LibreCarga · {c.covered} de {c.sources} fuentes confirmadas</strong>
          <p>{c.incomplete} con revisión pendiente · {data.originPending} sin acuse</p>
          {(status.pending || c.sources === 0) && <Button size="sm" variant="outline" onClick={onMissing}>
            Revisar cobertura de origen
          </Button>}
        </div>
        <div className="space-y-1">
          <strong>LibrePaq · {c.coverage.approved} aprobadas · {c.coverage.linked} cotejadas</strong>
          <p>{pending} pendientes · {blocked} bloqueadas · {rejected} rechazadas</p>
          {pending + blocked + rejected > 0 && (
            <Button size="sm" variant="outline" onClick={onPending}>Revisar propuestas</Button>
          )}
        </div>
      </div>
      <p className="text-muted-foreground">Consulta del {formatFechaHoraTexto(c.asOf)}.
        Los conteos de ambos sistemas pueden incluir el mismo movimiento.</p>
      <Share org={org} period={period} closing={c} />
    </section>
  );
}
