/**
 * FacturaPagosTabla — tabla presentacional del historial de pagos.
 * Extraída de `FacturaPagosSection` para respetar el límite de 200 líneas.
 * Migrada a `DataTable` (Ola F, punto 8) con `TABLE_DENSITY.embebida`.
 * Migrada a `ResponsiveDataTable` para eliminar scroll horizontal en móvil.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { AccionesPagoFactura } from "./AccionesPagoFactura";
import { Suspense } from "react";
import { CobroEnTesoreria } from "@/features/tesoreria";
import { Hint } from "@/components/shared/Hint";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { FORMAS_PAGO_SAT, labelDeCatalogo } from "@/constants/catalogosSAT";
import { PagoRepCell } from "./PagoRepCell";
import { FacturaPagosMobileCard } from "./FacturaPagosMobileCard";

export interface PagoRow {
  id: string;
  factura_id?: string;
  organization_id?: string;
  cuenta_bancaria_id?: string | null;
  lote_id?: string | null;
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
  pagos: PagoRow[];
  facturaId: string;
  facturaNumero?: string;
  organizationId?: string | null;
  clienteNombre?: string;
  rfcCliente?: string | null;
  moneda: string;
  canEdit: boolean;
  soloLectura?: boolean;
  onEliminar: (pagoId: string) => void;
  onCancelarRep: (pago: PagoRow) => void;
  onPreviewRep: (id: string, label: string) => void;
}

export function FacturaPagosTabla({
  pagos, facturaId, facturaNumero, organizationId, clienteNombre, rfcCliente, moneda, canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep,
}: Props) {
  // v13.823.287 — un pago con REP cancelado queda ANULADO: se conserva como
  // antecedente fiscal pero ya no cuenta para el saldo de la factura.
  const anulado = (p: PagoRow) => p.estado_rep === "Cancelado";
  const importeClase = (p: PagoRow) =>
    anulado(p) ? "text-muted-foreground line-through" : undefined;

  const detalleCobro = (p: PagoRow) => {
    if (!organizationId || !facturaNumero || soloLectura || anulado(p)
      || p.organization_id !== organizationId || p.factura_id !== facturaId) return null;
    return <Suspense fallback={null}>
      <CobroEnTesoreria org={organizationId} folio={facturaNumero} pago={p.id}
        cuenta={p.cuenta_bancaria_id} lote={p.lote_id} />
    </Suspense>;
  };

  const columns: ColumnDef<PagoRow, unknown>[] = defineColumns<PagoRow>([
    {
      id: "fecha", header: "Fecha", meta: { width: COL_W.fecha },
      cell: ({ row }) => (
        <div className="space-y-0.5">
          <div>{formatDate(row.original.fecha_pago)}</div>
          {anulado(row.original) && (
            <div className="text-label text-muted-foreground">Anulado</div>
          )}
        </div>
      ),
    },
    {
      id: "monto", header: "Monto", meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap" },
      cell: ({ row }) => (
        <span className={importeClase(row.original)}>
          {formatCurrency(Number(row.original.monto), row.original.moneda)}
        </span>
      ),
    },
    {
      id: "aplicado", header: "Aplicado", meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap" },
      cell: ({ row }) => (
        <span className={importeClase(row.original)}>
          {anulado(row.original)
            ? formatCurrency(0, moneda)
            : formatCurrency(Number(row.original.monto_aplicado_factura), moneda)}
        </span>
      ),
    },
    {
      id: "forma", header: "Forma", meta: { width: COL_W.short },
      cell: ({ row }) => labelDeCatalogo(FORMAS_PAGO_SAT, row.original.forma_pago),
    },
    {
      id: "referencia", header: "Referencia", meta: { width: COL_W.texto },
      cell: ({ row }) => (
        <div className="max-w-[220px]">
          <Hint label={row.original.referencia ?? ""}>
            <span className="block truncate">{row.original.referencia || "—"}</span>
          </Hint>
          {detalleCobro(row.original)}
        </div>
      ),
    },
    {
      id: "rep", header: "REP", meta: { width: COL_W.estado },
      cell: ({ row }) => {
        const p = row.original;
        return (
          <PagoRepCell
            pagoId={p.id} facturaId={facturaId} organizationId={organizationId}
            clienteNombre={clienteNombre} rfcCliente={rfcCliente}
            monto={Number(p.monto)} moneda={p.moneda}
            estadoRep={p.estado_rep ?? null} serieRep={p.serie_rep ?? null}
            folioRep={p.folio_rep ?? null} cancellationStatus={p.rep_cancellation_status ?? null}
            canEdit={canEdit} onPreview={onPreviewRep} soloLectura={soloLectura}
          />
        );
      },
    },

    ...(canEdit && !soloLectura
      ? [{
          id: "acciones", header: "", meta: { width: COL_W.acciones },
          cell: ({ row }: { row: { original: PagoRow } }) => (
            <AccionesPagoFactura pago={row.original} onEliminar={onEliminar} onCancelarRep={onCancelarRep} />
          ),
        }]
      : []),
  ]);

  return (
    <ResponsiveDataTable
      columns={columns}
      data={pagos}
      rowKey={(p) => p.id}
      density={TABLE_DENSITY.embebida}
      emptyMessage="Sin pagos registrados."
      mobileCard={(row) => (
        <FacturaPagosMobileCard
          row={row} detalleCobro={detalleCobro(row)} facturaId={facturaId} organizationId={organizationId}
          clienteNombre={clienteNombre} rfcCliente={rfcCliente}
          monedaFactura={moneda} canEdit={canEdit} soloLectura={soloLectura}
          onEliminar={onEliminar} onCancelarRep={onCancelarRep} onPreviewRep={onPreviewRep}
        />
      )}
    />
  );
}
