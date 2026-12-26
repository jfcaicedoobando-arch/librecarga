import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField, usePilotBankStart } from "./useBridgeView";
import { ROUTES } from "@/constants/routes";
import { Link } from "react-router";
import { OpeningReview, ReviewAdvice } from "./BridgeReview";
import { esUuid } from "@/lib/esUuid";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { bridge, type Detail, label, money, movementLabel, type Operation, polizaDelAcuse } from "./bridge";

export function MovementSource({ org, id, connected }: { org: string; id: string | null; connected: boolean }) {
  if (!id || !connected) return null;
  return (
    <section aria-label="Movimiento de origen" className="mb-4 space-y-2">
      <SectionHeading>Movimiento de origen</SectionHeading>
      <EventDetail org={org} id={id} />
    </section>
  );
}

function SourceLinks({ data }: { data: Detail }) {
  const { source, support, kind } = data;
  const linkStyle = "text-primary underline";
  return (
    <>
      {kind === "sale" && esUuid(source) && <Link className={linkStyle} to={`/facturacion/${source}`}>Abrir factura de venta</Link>}
      {kind === "purchase" && esUuid(source) && <Link className={linkStyle} to={`/compras/facturas/${source}`}>Abrir factura de proveedor</Link>}
      {data.originalAmount != null && data.coveredAmount != null && (
        <p className="tabular-nums">
          Original {money(data.originalAmount, data.currency)} · Facturado {money(data.coveredAmount, data.currency)}
          {data.coveredOn && <> al {data.coveredOn}</>}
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
            : "Comisión de broker"} · {money(item.amount, "MXN")}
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
          <p>{polizaDelAcuse(data.polizaId, data.state === "cancelled")}</p>
          <p>El acuse conserva la referencia del envío. Confirma en LibrePaq qué pólizas están vigentes en el ejercicio.</p>
        </div>
      )}
    </>
  );
}

export function EventDetail({ org, id }: { org: string; id: string }) {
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
      <p className="tabular-nums">{data.date} · {data.reference} · {money(data.amount, data.currency)} · TC {data.rate ?? "N/D"}</p>
      {data.state === "cancelled" && <p>Baja · {data.cancelledOn || "Fecha por confirmar"}</p>}
      {data.paymentOn && <p>Fecha del pago · {data.paymentOn}</p>}
      {data.reclassifiedOn && <p>Desvinculación · {data.reclassifiedOn}</p>}
      <OpeningReview data={data} />
      <ReviewAdvice data={data} />
      {data.uuid && <p>UUID {data.uuid}</p>}
      {data.relatedUuid && <p>Relacionado con {data.relatedUuid}</p>}
      {data.bankId && <p>Cuenta {data.bankId}</p>}
      {esUuid(data.bankId) && /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(data.date) && (
        <Link className="text-primary underline"
          to={ROUTES.TESORERIA_CONCILIACION + "?cuenta=" + data.bankId + "&mes=" + data.date.slice(0, 7)}>
          Revisar cuenta y periodo en Tesorería
        </Link>
      )}
      <SourceLinks data={data} />
      {data.applications?.map((part) => (
        <p key={part.id}>Aplicación {part.uuid || part.id} · {money(part.applied, part.currency)}</p>
      ))}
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
              className="min-h-10 min-w-0 basis-full text-left text-primary underline [overflow-wrap:anywhere] focus-visible:outline-2 sm:flex-1"
              aria-expanded={connected && selected === event.id}
              onClick={() => setSelected(selected === event.id ? "" : event.id)}
            >
              {movementLabel(event.kind, event.source, pilotStart)} · {event.reference || event.source}
              {event.kind === "rep" && event.origin_state === "active" && <> · Alta · {event.origin_day}</>}
              {event.origin_state === "cancelled" && <> · Baja {event.cancelled_on || "sin fecha confirmada"}</>}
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
            <p className="break-all text-body-sm">
              {polizaDelAcuse(event.poliza_id, event.origin_state === "cancelled")}
            </p>
          )}
          {connected && selected === event.id && <EventDetail org={org} id={event.id} />}
        </li>
      ))}
    </ul>
  );
}
