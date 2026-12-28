/**
 * Tarjeta móvil del historial de pagos de una factura.
 * Extraída al migrar `FacturaPagosTabla` a `ResponsiveDataTable`.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { AccionesPagoFactura } from "./AccionesPagoFactura";
import type { PagoRow } from "./FacturaPagosTabla";
import { MoneyCell } from "@/components/shared/MoneyCell";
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
  onEliminar: (pagoId: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
  onPreviewRep: (id: string, label: string) => void;
}

export function FacturaPagosMobileCard({
  row, detalleCobro, facturaId, organizationId, clienteNombre, rfcCliente, monedaFactura, canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep,
}: Props) {
  const anulado = row.estado_rep === "Cancelado";
  return (
    <div className="space-y-1.5">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="font-semibold text-body">{formatDate(row.fecha_pago)}</div>
          {anulado && <div className="text-label text-muted-foreground">Anulado</div>}
          <div className="text-body-sm text-muted-foreground">
            {labelDeCatalogo(FORMAS_PAGO_SAT, row.forma_pago)}
          </div>
          {row.referencia && (
            <div className="wrap-anywhere text-label text-muted-foreground">{row.referencia}</div>
          )}
        </div>
        <MoneyCell
          label="Monto"
          value={formatCurrency(Number(row.monto), row.moneda)}
          highlight={!anulado}
          className="sm:w-1/2 sm:shrink-0"
          valueClassName="whitespace-normal wrap-anywhere overflow-visible text-clip"
        />
      </div>
      {detalleCobro}
      <MoneyCell
        label="Aplicado"
        valueClassName="whitespace-normal wrap-anywhere overflow-visible text-clip"
        value={formatCurrency(anulado ? 0 : Number(row.monto_aplicado_factura), monedaFactura)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <PagoRepCell
          pagoId={row.id}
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
          canEdit={canEdit}
          onPreview={onPreviewRep}
          soloLectura={soloLectura}
        />

        {canEdit && !soloLectura && <AccionesPagoFactura pago={row} onEliminar={onEliminar} onCancelarRep={onCancelarRep} />}
      </div>
    </div>
  );
}
