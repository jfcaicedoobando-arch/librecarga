/**
 * Tarjeta móvil del historial de pagos de una factura.
 * Extraída al migrar `FacturaPagosTabla` a `ResponsiveDataTable`.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { AccionesPagoFactura } from "./AccionesPagoFactura";
import type { PagoRow } from "./FacturaPagosTabla";
import { esPagoAnulado } from "@/lib/financial/saldoFactura";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { FORMAS_PAGO_SAT, labelDeCatalogo } from "@/constants/catalogosSAT";
import { PagoRepCell } from "./PagoRepCell";

interface Props {
  detalleCobro?: React.ReactNode;
  row: PagoRow;
  facturaId: string;
  organizationId?: string | null;
  clienteNombre?: string;
  rfcCliente?: string | null;
  monedaFactura: string;
  canEdit: boolean;
  soloLectura?: boolean;
  onSustituir?: (pago: PagoRow) => void;
  onEliminar: (pagoId: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
  onPreviewRep: (id: string, label: string, uuidRep?: string) => void;
}

function montoUnico(row: PagoRow, moneda: string, aplicado: number) {
  return !esPagoAnulado(row) && row.moneda === moneda && Number(row.monto) === aplicado;
}

export function FacturaPagosMobileCard({
  row, detalleCobro, facturaId, organizationId, clienteNombre, rfcCliente, monedaFactura, canEdit, soloLectura,
  onEliminar, onCancelarRep, onPreviewRep, onSustituir,
}: Props) {
  const anulado = esPagoAnulado(row);
  const aplicado = anulado ? 0 : Number(row.monto_aplicado_factura);
  const coincide = montoUnico(row, monedaFactura, aplicado);
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="text-body font-semibold tabular-nums">{formatDate(row.fecha_pago)}</div>
        {anulado && <div className="text-label text-muted-foreground">Anulado</div>}
        <div className="text-body-sm text-muted-foreground">{labelDeCatalogo(FORMAS_PAGO_SAT, row.forma_pago)}</div>
      </div>
      <dl className="flex flex-col gap-y-1 text-body-sm tabular-nums">
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">{coincide ? "Recibido y aplicado" : "Recibido"}</dt>
          <dd className={`whitespace-normal wrap-anywhere overflow-visible ${anulado ? "line-through" : "font-semibold"}`}>
            {formatCurrency(Number(row.monto), row.moneda)}
          </dd>
        </div>
        {!coincide && <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-muted-foreground">Aplicado</dt>
          <dd className="whitespace-normal wrap-anywhere overflow-visible font-semibold">{formatCurrency(aplicado, monedaFactura)}</dd>
        </div>}
      </dl>
      {(row.referencia || detalleCobro) && <div className="wrap-anywhere text-body-sm">
        {row.referencia && <p className="font-medium">{row.referencia}</p>}
        {detalleCobro}
      </div>}
      <div className="flex flex-wrap items-center gap-1 border-t pt-2 sm:gap-2">
        <PagoRepCell
          pagoId={row.id}
          uuidRep={row.uuid_rep ?? undefined}
          facturaId={facturaId}
          organizationId={organizationId}
          clienteNombre={clienteNombre}
          rfcCliente={rfcCliente}
          monto={Number(row.monto)}
          moneda={row.moneda}
          estadoRep={row.estado_rep ?? null}
          serieRep={row.serie_rep ?? null}
          folioRep={row.folio_rep ?? null}
          cancellationStatus={row.rep_cancellation_status ?? null}
          facturapiRepId={row.facturapi_rep_id}
          facturapiRepClaimAt={row.facturapi_rep_claim_at}
          canEdit={canEdit}
          onPreview={onPreviewRep}
          soloLectura={soloLectura}
        />

        {canEdit && !soloLectura && <AccionesPagoFactura pago={row} onEliminar={onEliminar}
          onCancelarRep={onCancelarRep} onSustituir={onSustituir} />}
      </div>
    </div>
  );
}
