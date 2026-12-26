/**
 * Tarjeta móvil del historial de pagos de una factura.
 * Extraída al migrar `FacturaPagosTabla` a `ResponsiveDataTable`.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { Trash2, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { FORMAS_PAGO_SAT, labelDeCatalogo } from "@/constants/catalogosSAT";
import { PagoRepCell } from "./PagoRepCell";

interface PagoRow {
  id: string;
  fecha_pago: string;
  monto: number | string;
  monto_aplicado_factura: number | string;
  moneda: string;
  forma_pago: string;
  referencia?: string | null;
  estado_rep?: string | null;
  serie_rep?: string | null;
  folio_rep?: number | string | null;
  uuid_rep?: string | null;
  rep_cancelado_en?: string | null;
  rep_cancellation_status?: string | null;
}

interface Props {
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

function derivarEstadoRep(row: PagoRow) {
  const cs = (row.rep_cancellation_status ?? "").toLowerCase();
  const repVivo = !!row.uuid_rep && !row.rep_cancelado_en && cs !== "accepted";
  const repEnVerificacion = repVivo && ["pending", "verifying"].includes(cs);
  return {
    repVivo,
    repCancelable: repVivo && !repEnVerificacion,
    anulado: row.estado_rep === "Cancelado",
    hintEliminar: repVivo
      ? "Cancela el REP (complemento de pago) antes de eliminar este pago"
      : "Eliminar pago",
  };
}

export function FacturaPagosMobileCard({
  row, facturaId, organizationId, clienteNombre, rfcCliente, monedaFactura, canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep,
}: Props) {
  const { repVivo, repCancelable, anulado, hintEliminar } = derivarEstadoRep(row);
  return (
    <div className="space-y-1.5">
      <div className="flex items-start justify-between gap-2">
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
          className="shrink-0 max-w-[48%]"
        />
      </div>
      <MoneyCell
        label="Aplicado"
        value={formatCurrency(anulado ? 0 : Number(row.monto_aplicado_factura), monedaFactura)}
      />
      <div className="flex items-center justify-between gap-2">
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

        {canEdit && (
          <div className="flex items-center gap-1">
            {repCancelable && (
              <Hint label="Cancelar REP ante el SAT">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCancelarRep(row);
                  }}
                  aria-label="Cancelar REP"
                >
                  <Ban className="size-4 text-destructive" />
                </Button>
              </Hint>
            )}
            <Hint label={hintEliminar}>
              <span className="inline-flex" tabIndex={repVivo ? 0 : undefined}>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={repVivo}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (repVivo) return;
                    onEliminar(row.id);
                  }}
                  aria-label="Eliminar pago"
                >
                  <Trash2 className="size-4 text-destructive" />
                </Button>
              </span>
            </Hint>
          </div>
        )}
      </div>
    </div>
  );
}
