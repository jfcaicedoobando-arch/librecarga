import { Amount, BankLinks, References } from "./BridgeBankLinks";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField, usePilotBankStart } from "./useBridgeView";
import { Link } from "react-router";
import { OpeningReview, ReviewAdvice } from "./BridgeReview";
import { esUuid } from "@/lib/esUuid";
import { formatDate } from "@/lib/formatters";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { bridge, type Detail, label, money, movementLabel, type Operation, polizaDelAcuse } from "./bridge";

export function MovementSource({ org, id, connected, company }: { org: string; id: string | null; connected: boolean; company?: string }) {
  if (!id || !connected) return null;
  return (
    <section aria-label="Movimiento de origen" className="mb-4 space-y-2">
      <SectionHeading>Movimiento de origen</SectionHeading>
      <EventDetail org={org} id={id} company={company} />
    </section>
  );
}

function SourceLinks({ data }: { data: Detail }) {
  const { source, support, kind } = data;
  const linkStyle = "inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0";
  return (
    <>
      {kind === "sale" && esUuid(source) && <Link className={linkStyle} to={`/facturacion/${source}`}>Abrir factura de venta</Link>}
      {kind === "purchase" && esUuid(source) && <Link className={linkStyle} to={`/compras/facturas/${source}`}>Abrir factura de proveedor</Link>}
      {data.originalAmount != null && data.coveredAmount != null && (
        <p className="tabular-nums">
          Original {money(data.originalAmount, data.currency)} · Facturado {money(data.coveredAmount, data.currency)}
          {data.coveredOn && <> al {formatDate(data.coveredOn)}</>}
        </p>
      )}
      {data.allocations?.map((part, index) => (
        <p key={part.shipmentId + index}>
          {esUuid(part.shipmentId)
            ? <Link className={linkStyle} to={`/embarques/${part.shipmentId}?tab=${kind === "accrual_cost" ? "costos" : "facturacion"}`}>
              {part.reference}
            </Link>
            : part.reference}
          {" · "}{part.mode} · <span className="tabular-nums">{money(part.amount, data.currency)}</span>
        </p>
      ))}
      {kind === "commission" && esUuid(support) &&
        <Link className={linkStyle} to={`/facturacion/${support}`}>Abrir factura del cobro</Link>}
      {kind === "commission" && esUuid(source) &&
        <Link className={linkStyle} to={`/comisiones?origen=${source}`}>Revisar comisión</Link>}
      {kind === "commission_payment" && esUuid(source) &&
        <Link className={linkStyle} to={`/comisiones?tab=liquidaciones&liquidacion=${source}`}>Revisar liquidación</Link>}
      {data.commissions?.map((item) => (
        <p key={item.source}>
          {esUuid(item.source)
            ? <Link className={linkStyle} to={`/comisiones?origen=${item.source}`}>Revisar comisión</Link>
            : "Comisión de broker"} · <span className="tabular-nums">{money(item.amount, "MXN")}</span>
        </p>
      ))}
    </>
  );
}

function SourceHeading({ data }: { data: Detail }) {
  const pilotStart = usePilotBankStart();
  return (
    <>
      {data.kind && <strong>{movementLabel(data.kind, data.source, pilotStart)}{data.status && " · " + label(data.status)}</strong>}
      {data.polizaId && (
        <div>
          <p className="font-mono">{polizaDelAcuse(data.polizaId, data.state === "cancelled")}</p>
          <p>El acuse conserva la referencia del envío. Confirma en LibrePaq qué pólizas están vigentes en el ejercicio.</p>
        </div>
      )}
    </>
  );
}

export function EventDetail({ org, id, company }: { org: string; id: string; company?: string }) {
  const query = useQuery({
    queryKey: bridgeKeys.detail(org, id),
    queryFn: () => bridge<Detail>(org, "detail", { id }),
    retry: false,
  });
  if (query.error) return (
    <ErrorStateInline
      message={query.error.message}
      onRetry={() => void query.refetch()}
      retrying={query.isFetching}
    />
  );
  const data = query.data;
  if (!data) return <p role="status">Consultando documento…</p>;
  return (
    <div className="grid min-w-0 gap-1 rounded-md bg-muted p-3 text-body-sm [overflow-wrap:anywhere]">
      <SourceHeading data={data} />
      <Amount data={data} />
      {data.state === "cancelled" && <p>Baja · {data.cancelledOn ? formatDate(data.cancelledOn) : "Fecha por confirmar"}</p>}
      {data.paymentOn && data.paymentOn !== data.date && <p>Fecha del pago · {formatDate(data.paymentOn)}</p>}
      {data.reclassifiedOn && <p>Desvinculación · {formatDate(data.reclassifiedOn)}</p>}
      <OpeningReview data={data} />
      <ReviewAdvice data={data} />
      <SourceLinks data={data} />
      <BankLinks org={org} data={data} company={company} />
      <References data={data} />
    </div>
  );
}
function RetryNotice({ event, paused }: { event: Operation; paused?: boolean }) {
  if (!["retry", "failed"].includes(event.status)) return null;
  return (
    <p className="text-body-sm text-muted-foreground">
      Intentos registrados · {event.attempts ?? 0}.
      {" "}{paused
        ? "Reprocesar conserva la pausa. Un administrador debe reanudar los envíos para entregar el movimiento."
        : "Revisa la causa en Excepciones antes de solicitar otro intento."}
    </p>
  );
}

function eventReference(event: Operation) {
  const reference = event.reference || event.source;
  if (reference && !esUuid(reference)) return reference;
  return event.origin_day || event.created_at?.slice(0, 10) || event.id.slice(0, 8);
}

function canRetry(event: Operation) {
  return event.reason !== "LC_CFDI_REQUIRES_NEW_VERSION" && ["rejected", "blocked", "retry", "failed"].includes(event.status);
}

export function Movements(
  { org, events, busy, retry, batchOnly, paused, connected = true }: {
    org: string; events: Operation[]; busy: boolean; retry: (id: string) => void;
    batchOnly?: boolean; paused?: boolean; connected?: boolean;
  },
) {
  const [selected, setSelected] = useBridgeField("selectedMovement", "");
  const pilotStart = usePilotBankStart();
  if (!events.length) return (
    <EmptyStateInline message={batchOnly
      ? "Sin eventos en el lote mensual. Selecciona «Ver todos los movimientos» para ampliar la consulta."
      : "Sin movimientos en esta página. Revisa el mes en Configuración para consultar los documentos de origen."} />
  );
  return (
    <ul className="divide-y">
      {events.map((event) => (
        <li key={event.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!connected}
              className="min-h-11 min-w-0 basis-full text-left text-primary underline [overflow-wrap:anywhere] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0 sm:flex-1"
              aria-expanded={connected && selected === event.id}
              onClick={() => setSelected(selected === event.id ? "" : event.id)}
            >
              {movementLabel(event.kind, event.source, pilotStart)}
              {" · " + eventReference(event)}
              {event.kind === "rep" && event.origin_state === "active" && event.origin_day && <> · Alta · {formatDate(event.origin_day)}</>}
              {event.origin_state === "cancelled" && <> · Baja {event.cancelled_on ? formatDate(event.cancelled_on) : "sin fecha confirmada"}</>}
              {event.version != null && <span className="sr-only"> · versión {event.version}</span>}
            </button>
            {event.amount != null && <span className="tabular-nums">{money(Number(event.amount), event.currency)}</span>}
            <strong>{label(event.status)}</strong>
            {canRetry(event) &&
              (
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => retry(event.id)}
                >
                  Reprocesar
                </Button>
              )}
          </div>
          <RetryNotice event={event} paused={paused} />
          {event.reason && (
            <p className="text-body-sm">
              {event.reason === "LC_CFDI_REQUIRES_NEW_VERSION"
                ? "La compra tiene UUID. Un administrador debe preparar de nuevo el mes para cotejar el XML."
                : event.reason}
            </p>
          )}
          {event.poliza_id && (
            <p className="break-all font-mono text-body-sm">
              {polizaDelAcuse(event.poliza_id, event.origin_state === "cancelled")}
            </p>
          )}
          {connected && selected === event.id && <EventDetail org={org} id={event.id} />}
        </li>
      ))}
    </ul>
  );
}
