import { useQuery } from "@tanstack/react-query";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatDate } from "@/lib/formatters";
import { bridge, type Detail, money } from "./bridge";
import { bridgeKeys } from "./queryKeys";

export function EventDetail({ org, id }: { org: string; id: string }) {
  const query = useQuery({
    queryKey: bridgeKeys.detail(org, id),
    queryFn: () => bridge<Detail>(org, "detail", { id }),
    retry: false,
  });
  if (query.error) {
    return (
      <ErrorStateInline
        title="No se pudo consultar el documento"
        message={query.error.message}
        onRetry={() => void query.refetch()}
        retrying={query.isFetching}
      />
    );
  }
  const data = query.data;
  if (!data) return <p role="status" className="text-body-sm text-muted-foreground">Consultando documento…</p>;
  return (
    <div className="grid gap-1.5 break-words rounded-md border bg-muted/40 p-3 text-body-sm tabular-nums">
      <p>
        <span className="font-medium">{formatDate(data.date)}</span> · {data.reference} · {money(data.amount, data.currency)} · TC {data.rate ?? "N/D"}
      </p>
      {data.state === "cancelled" && <p>Baja · {data.cancelledOn ? formatDate(data.cancelledOn) : "Fecha por confirmar"}</p>}
      {data.paymentOn && <p>Fecha del pago · {formatDate(data.paymentOn)}</p>}
      {data.reclassifiedOn && <p>Desvinculación · {formatDate(data.reclassifiedOn)}</p>}
      {data.openAmount != null && <p>Saldo abierto al corte {money(data.openAmount, data.currency)}</p>}
      {data.issue && <p>{data.issue}</p>}
      {data.uuid && <p className="font-mono text-label">UUID {data.uuid}</p>}
      {data.relatedUuid && <p className="font-mono text-label">Relacionado con {data.relatedUuid}</p>}
      {data.bankId && <p>Cuenta {data.bankId}</p>}
      {data.allocations?.map((part, index) => (
        <p key={part.shipmentId + index}>{part.reference} · {part.mode} · {money(part.amount, data.currency)}</p>
      ))}
      {data.applications?.map((part) => (
        <p key={part.id}>Aplicación {part.uuid || part.id} · {money(part.applied, part.currency)}</p>
      ))}
    </div>
  );
}
