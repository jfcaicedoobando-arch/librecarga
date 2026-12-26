import { useMemo, useState } from "react";
import { useExpedienteContable } from "../hooks/useExpedienteContable";
import { Link } from "react-router";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatDate } from "@/lib/formatters";
import { label, money, polizaDelAcuse } from "@/features/contabilidad";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { esUuid } from "@/lib/esUuid";
import {
  esProvision, expedienteContable, type MovimientoExpediente,
} from "../domain/expedienteContable";

const linkStyle = "text-primary underline underline-offset-2";

function documento(m: MovimientoExpediente) {
  const id = m.kind === "commission" ? m.support : ["sale", "purchase"].includes(m.kind) ? m.source : undefined;
  if (!id || !esUuid(id)) return null;
  const path = m.kind === "purchase" ? "/compras/facturas/" : "/facturacion/";
  return <Link className={linkStyle} to={path + id}>Abrir factura</Link>;
}

function Enlaces({ movement: m, shipment }: { movement: MovimientoExpediente; shipment: string }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-2">
      {documento(m)}
      {esProvision(m) && (
        <Link className={linkStyle} to={`/embarques/${shipment}?tab=${m.kind === "accrual_cost" ? "costos" : "facturacion"}`}>
          {m.kind === "accrual_cost" ? "Revisar costos" : "Revisar proformas"}
        </Link>
      )}
      {m.kind === "commission" && esUuid(m.source) &&
        <Link className={linkStyle} to={`/comisiones?origen=${m.source}`}>Revisar comisión</Link>}
      {m.kind === "commission_payment" && esUuid(m.source) &&
        <Link className={linkStyle} to={`/comisiones?tab=liquidaciones&liquidacion=${m.source}`}>Revisar liquidación</Link>}
      {m.id && esUuid(m.id) &&
        <Link className={linkStyle} to={`/contabilidad/librepaq?evento=${m.id}`}>Ver envío y soporte</Link>}
    </div>
  );
}

function Importes({ m, issue }: { m: MovimientoExpediente; issue?: string }) {
  if (esProvision(m)) {
    return (
      <p className="tabular-nums">
        Original {money(m.originalAmount ?? null, m.currency)} · Facturado {money(m.coveredAmount ?? null, m.currency)}
        {m.coveredOn && " al " + formatDate(m.coveredOn)}
        {m.state === "active" && !issue && <> · Residual {money(m.amount, m.currency)}</>}
      </p>
    );
  }
  const amount = m.shipmentAmount;
  if (amount == null) return <p>Sin importe atribuido a este embarque.</p>;
  return <p className="tabular-nums">En este embarque {money(amount, m.currency)}</p>;
}

function Contenido({ events, shipment }: { events: MovimientoExpediente[]; shipment: string }) {
  const [onlyReview, setOnlyReview] = useState(false);
  const { rows, reviewCount, totals } = useMemo(() => expedienteContable(events, shipment), [events, shipment]);
  const filtered = onlyReview && reviewCount > 0;
  if (!rows.length) return <p>Este embarque aún no tiene movimientos contables.</p>;
  return (
    <>
      {totals.length > 0 && (
        <div className="space-y-1 rounded-md bg-muted p-3">
          <p className="font-medium">Pendiente de facturar en origen</p>
          {totals.map((t) => (
            <p key={t.currency} className="tabular-nums">
              Ingresos {money(t.income, t.currency)} · Costos {money(t.cost, t.currency)}
            </p>
          ))}
          <p className="text-muted-foreground">Solo incluye provisiones con soporte e importes comprobables.</p>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="tabular-nums">{rows.length} movimientos · {reviewCount} por revisar</p>
        {reviewCount > 0 && (
          <Button size="sm" variant="outline" aria-pressed={filtered} onClick={() => setOnlyReview(!filtered)}>
            {filtered ? "Ver todos" : "Solo por revisar"}
          </Button>
        )}
      </div>
      <ul className="divide-y">
        {rows.filter((r) => !filtered || r.review).map(({ m, issue, state }) => (
          <li key={m.kind + ":" + m.source} className="space-y-1 break-words py-3">
            <SectionHeading as="h3" variant="subsection">
              {label(m.kind)} · <span className="font-mono">{m.reference}</span> · {formatDate(m.date)}
            </SectionHeading>
            <p>{state}{m.cancelledOn && " · " + formatDate(m.cancelledOn)} · {m.status ? label(m.status) : "Sin envío"}</p>
            <Importes m={m} issue={issue} />
            {issue && <p className="font-medium">{issue}</p>}
            {m.polizaId && <p>{polizaDelAcuse(m.polizaId, m.state === "cancelled")}</p>}
            <Enlaces movement={m} shipment={shipment} />
          </li>
        ))}
      </ul>
    </>
  );
}

function Consulta({ org, shipment }: { org: string; shipment: string }) {
  const q = useExpedienteContable(org, shipment);
  if (q.isError) return (
    <div role="alert" className="space-y-2">
      <p>No se pudo consultar el expediente contable.</p>
      <Button variant="outline" onClick={() => void q.refetch()}>Reintentar</Button>
    </div>
  );
  if (q.isPending) return <p role="status">Consultando expediente contable…</p>;
  if (!q.data?.linked) return null;
  return (
    <section aria-label="Expediente contable">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Expediente contable</CardTitle>
          <Button disabled={q.isFetching} variant="outline" size="sm" onClick={() => void q.refetch()}>
            Actualizar expediente
          </Button>
        </CardHeader>
        <CardContent className="space-y-3 text-body">
          <Contenido events={q.data.events} shipment={shipment} />
        </CardContent>
      </Card>
    </section>
  );
}

export function ExpedienteContable({ embarqueId }: { embarqueId: string }) {
  const { role, isSuperAdmin } = usePermissions();
  const { organizationId } = useOrgActiva();
  if (isSuperAdmin || !hasRouteAccess(role, "/contabilidad/librepaq") || !organizationId || !esUuid(embarqueId)) return null;
  return <Consulta key={organizationId + embarqueId} org={organizationId} shipment={embarqueId} />;
}
