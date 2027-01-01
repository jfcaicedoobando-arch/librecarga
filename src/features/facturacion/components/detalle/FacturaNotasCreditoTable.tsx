import { useState } from "react";
import { defineColumns } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { DialogPreviewCfdiPdf } from "@/features/facturacion/components/DialogPreviewCfdiPdf";
import { FacturaNotasCreditoMobileCard } from "./FacturaNotasCreditoMobileCard";
import {
  AccionesNotaCredito, EstadoNota, FolioNotaCredito, type NotaCreditoRow, type OpcionesNotaCredito,
} from "./NotaCreditoCeldas";

export type { NotaCreditoRow } from "./NotaCreditoCeldas";

interface Props extends OpcionesNotaCredito {
  notas: NotaCreditoRow[];
}

export function FacturaNotasCreditoTable({ notas, ...opciones }: Props) {
  const [previewNc, setPreviewNc] = useState<NotaCreditoRow | null>(null);
  const acciones = { ...opciones, onPreview: setPreviewNc };
  const columns = defineColumns<NotaCreditoRow>([
    {
      id: "folio", header: "Folio", meta: { width: COL_W.folio, className: "font-mono text-body-sm" },
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5">
          <FolioNotaCredito row={row.original} />
        </span>
      ),
    },
    { id: "fecha", header: "Fecha", meta: { width: COL_W.fecha }, cell: ({ row }) => formatDate(row.original.fecha_emision) },
    { id: "motivo", header: "Motivo", meta: { width: COL_W.texto }, cell: ({ row }) => row.original.motivo },
    {
      id: "estado", header: "Estado", meta: { width: COL_W.estado },
      cell: ({ row }) => <EstadoNota estado={row.original.estado} />,
    },
    {
      id: "monto", header: "Monto", meta: { width: COL_W.monto, align: "right", className: "tabular-nums" },
      cell: ({ row }) => formatCurrency(Number(row.original.monto), row.original.moneda),
    },
    {
      id: "acciones", header: "Acciones", meta: { width: opciones.onVinculos ? "w-72" : "w-44", align: "right" },
      cell: ({ row }) => <AccionesNotaCredito {...acciones} row={row.original} />,
    },
  ]);

  return (
    <>
      <ResponsiveDataTable
        columns={columns}
        data={notas}
        rowKey={(n) => n.id}
        density={TABLE_DENSITY.embebida}
        emptyMessage="Sin notas de crédito."
        mobileCard={(row) => <FacturaNotasCreditoMobileCard {...acciones} row={row} />}
      />
      <DialogPreviewCfdiPdf
        open={!!previewNc}
        onOpenChange={(o) => !o && setPreviewNc(null)}
        notaCreditoId={previewNc?.id}
        title={previewNc ? `Nota de crédito ${previewNc.serie ?? ""}${previewNc.folio_fiscal ?? previewNc.folio}` : "Nota de crédito"}
      />
    </>
  );
}
