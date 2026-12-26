/**
 * FacturaPagosTabla — tabla presentacional del historial de pagos.
 * Extraída de `FacturaPagosSection` para respetar el límite de 200 líneas.
 * Migrada a `DataTable` (Ola F, punto 8) con `TABLE_DENSITY.embebida`.
 * Migrada a `ResponsiveDataTable` para eliminar scroll horizontal en móvil.
 * v13.823.240 — Agrega acción "Cancelar REP" para pagos con complemento vigente.
 */
import { Trash2, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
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
  pagos, facturaId, organizationId, clienteNombre, rfcCliente, moneda, canEdit, soloLectura, onEliminar, onCancelarRep, onPreviewRep,
}: Props) {
  // v13.823.287 — un pago con REP cancelado queda ANULADO: se conserva como
  // antecedente fiscal pero ya no cuenta para el saldo de la factura.
  const anulado = (p: PagoRow) => p.estado_rep === "Cancelado";
  const importeClase = (p: PagoRow) =>
    anulado(p) ? "text-muted-foreground line-through" : undefined;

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
        <Hint label={row.original.referencia ?? ""}>
          <span className="block max-w-[200px] truncate">
            {row.original.referencia || "—"}
          </span>
        </Hint>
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

    ...(canEdit
      ? [{
          id: "acciones", header: "", meta: { width: COL_W.acciones },
          cell: ({ row }: { row: { original: PagoRow } }) => {
            const p = row.original;
            const cs = (p.rep_cancellation_status ?? "").toLowerCase();
            const repVivo = !!p.uuid_rep && !p.rep_cancelado_en && cs !== "accepted";
            const repEnVerificacion = repVivo && ["pending", "verifying"].includes(cs);
            const repCancelable = repVivo && !repEnVerificacion;
            return (
              <div className="flex items-center justify-end gap-1" data-no-row-nav onClick={(e) => e.stopPropagation()}>
                {repCancelable && (
                  <Hint label="Cancelar REP ante el SAT">
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() => onCancelarRep(p)}
                      aria-label="Cancelar REP"
                    >
                      <Ban className="size-4 text-destructive" />
                    </Button>
                  </Hint>
                )}
                <Hint
                  label={
                    repVivo
                      ? "Cancela el REP (complemento de pago) antes de eliminar este pago"
                      : "Eliminar pago"
                  }
                >
                  <span className="inline-flex" tabIndex={repVivo ? 0 : undefined}>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={repVivo}
                      onClick={() => {
                        if (repVivo) return;
                        onEliminar(p.id);
                      }}
                      aria-label="Eliminar pago"
                    >
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </span>
                </Hint>
              </div>
            );
          },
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
          row={row} facturaId={facturaId} organizationId={organizationId}
          clienteNombre={clienteNombre} rfcCliente={rfcCliente}
          monedaFactura={moneda} canEdit={canEdit} soloLectura={soloLectura}
          onEliminar={onEliminar} onCancelarRep={onCancelarRep} onPreviewRep={onPreviewRep}
        />
      )}
    />
  );
}
