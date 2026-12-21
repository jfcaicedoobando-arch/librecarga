import { bridgeKeys } from "./queryKeys";
import { useState } from "react";
import { Link } from "react-router";
import { diagnosis } from "./diagnosis";
import { esUuid } from "@/lib/esUuid";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { bridge, type Catalog, type Detail, label, money, type Operation } from "./bridge";

export function Equivalences({ org }: { org: string }) {
  const catalog = useQuery({
    queryKey: bridgeKeys.catalogs(org),
    queryFn: () => bridge<Catalog>(org, "catalogs"),
    retry: false,
  });
  if (catalog.error) return <p role="alert">{catalog.error.message}</p>;
  if (!catalog.data) return <p role="status">Consultando cuentas…</p>;
  const { accounts, segments, parties, mappings } = catalog.data;
  return (
    <section className="space-y-3">
      <p>{accounts.length} cuentas afectables · {parties.length} terceros · {segments.length} segmentos</p>
      <p className="text-muted-foreground text-sm">
        El contador configura las equivalencias en LibrePaq, dentro de Integraciones → LibreCarga.
      </p>
      <dl>
        {mappings.map((row) => {
          const target = row.account_id
            ? accounts.find((a) => a.id === row.account_id)
            : segments.find((s) => s.id === row.segment_id);
          return (
            <div key={row.key} className="flex flex-wrap justify-between gap-3 border-b py-3">
              <dt className="break-all">{row.key}</dt>
              <dd>{target ? target.code + " · " + target.name : "Revisar destino"}</dd>
            </div>
          );
        })}
      </dl>
      {!mappings.length && <p>Falta configurar equivalencias.</p>}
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
        <p>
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
          {" · "}{part.mode} · {money(part.amount, data.currency)}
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
  return (
    <>
      {data.kind && <strong>{label(data.kind)}{data.status && " · " + label(data.status)}</strong>}
      {data.polizaId && <p>Póliza {data.polizaId}</p>}
    </>
  );
}

export function EventDetail({ org, id }: { org: string; id: string }) {
  const query = useQuery({
    queryKey: bridgeKeys.detail(org, id),
    queryFn: () => bridge<Detail>(org, "detail", { id }),
    retry: false,
  });
  if (query.error) return <p role="alert">{query.error.message}</p>;
  const data = query.data;
  if (!data) return <p role="status">Consultando documento…</p>;
  return (
    <div className="grid gap-1 break-words rounded-md bg-muted p-3 text-sm">
      <SourceHeading data={data} />
      <p>{data.date} · {data.reference} · {money(data.amount, data.currency)} · TC {data.rate ?? "N/D"}</p>
      {data.state === "cancelled" && <p>Baja · {data.cancelledOn || "Fecha por confirmar"}</p>}
      {data.paymentOn && <p>Fecha del pago · {data.paymentOn}</p>}
      {data.reclassifiedOn && <p>Desvinculación · {data.reclassifiedOn}</p>}
      {data.openAmount != null && <p>Saldo abierto al corte {money(data.openAmount, data.currency)}</p>}
      {diagnosis(data) && <p>{diagnosis(data)}</p>}
      {data.uuid && <p>UUID {data.uuid}</p>}
      {data.relatedUuid && <p>Relacionado con {data.relatedUuid}</p>}
      {data.bankId && <p>Cuenta {data.bankId}</p>}
      <SourceLinks data={data} />
      {data.applications?.map((part) => (
        <p key={part.id}>Aplicación {part.uuid || part.id} · {money(part.applied, part.currency)}</p>
      ))}
    </div>
  );
}
export function Movements(
  { org, events, busy, retry }: { org: string; events: Operation[]; busy: boolean; retry: (id: string) => void },
) {
  const [selected, setSelected] = useState("");
  if (!events.length) return <p>No hay movimientos en esta página.</p>;
  return (
    <ul className="divide-y">
      {events.map((event) => (
        <li key={event.id} className="space-y-2 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="min-w-0 flex-1 break-all text-left text-primary underline"
              aria-expanded={selected === event.id}
              onClick={() => setSelected(selected === event.id ? "" : event.id)}
            >
              {label(event.kind)} · {event.reference || event.source}
              {event.kind === "rep" && event.origin_state === "active" && <> · Alta · {event.origin_day}</>}
              {event.origin_state === "cancelled" && <> · Baja {event.cancelled_on || "sin fecha confirmada"}</>}
              {event.version != null && <span className="sr-only"> · versión {event.version}</span>}
            </button>
            {event.amount && <span className="tabular-nums">{money(Number(event.amount), event.currency)}</span>}
            <strong>{label(event.status)}</strong>
            {event.reason !== "LC_CFDI_REQUIRES_NEW_VERSION" && ["rejected", "blocked", "retry", "failed"].includes(event.status) &&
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
          {event.reason && (
            <p className="text-sm">
              {event.reason === "LC_CFDI_REQUIRES_NEW_VERSION"
                ? "La compra tiene UUID. Un administrador debe preparar de nuevo el mes para cotejar el XML."
                : event.reason}
            </p>
          )}
          {event.poliza_id && (
            <p className="break-all text-sm">
              {event.origin_state === "cancelled" ? "Póliza de reversión" : "Póliza"} {event.poliza_id}
            </p>
          )}
          {selected === event.id && <EventDetail org={org} id={event.id} />}
        </li>
      ))}
    </ul>
  );
}
