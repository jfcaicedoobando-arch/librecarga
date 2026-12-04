import { StatusBadge } from "@/components/shared/StatusBadge";
import { ChevronRight, Receipt } from "lucide-react";
import { useNavigate } from "react-router";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { ProformaConFactura } from "@/features/proformas/services";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { subtotalesVigentesFacturas } from "./historialFacturas.helpers";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";

interface Factura {
  id: string;
  numero: string;
  total: number;
  moneda: string;
  fecha_emision: string;
  estado: string;
  proforma_id?: string | null;
  factura_pdf_url?: string | null;
  factura_xml_url?: string | null;
}

interface Props {
  facturas: Factura[];
  proformas: ProformaConFactura[];
  /** Si es false (ej. coordinador_logistico), oculta el enlace a `/facturacion/:id`. */
  canVerFacturacion?: boolean;
}

export function HistorialFacturas({ facturas, proformas, canVerFacturacion = true }: Props) {
  const navigate = useNavigate();

  const columns: ColumnDef<Factura, unknown>[] = defineColumns<Factura>([
    { id: "numero", header: "# Factura", meta: { className: "font-medium" }, cell: ({ row }) => row.original.numero },
    {
      id: "proforma",
      header: "Proforma",
      meta: { className: "text-body-sm" },
      cell: ({ row }) => {
        const f = row.original;
        if (!f.proforma_id) return <span className="text-muted-foreground">—</span>;
        const num = proformas.find(p => p.id === f.proforma_id)?.numero;
        if (!num) return <span className="text-muted-foreground">—</span>;
        return (
          <Button
            variant="link"
            className="h-auto p-0 font-mono text-info"
            onClick={(e) => { e.stopPropagation(); navigate(`/proformas/${f.proforma_id}`); }}
          >
            {num}
          </Button>
        );
      },
    },
    {
      id: "monto",
      header: "Monto",
      meta: { align: "right", className: "tabular-nums" },
      cell: ({ row }) => formatCurrency(Number(row.original.total), row.original.moneda),
    },
    { id: "fecha", header: "Fecha", cell: ({ row }) => formatDate(row.original.fecha_emision) },
    {
      id: "estado",
      header: "Estado",
      cell: ({ row }) => <StatusBadge domain="factura" status={row.original.estado} />,
    },
    ...(canVerFacturacion
      ? [
          {
            id: "chevron",
            header: "",
            meta: { align: "right" as const, className: "w-8" },
            cell: () => (
              <ChevronRight className="size-4 ml-auto text-muted-foreground transition-colors group-hover:text-foreground" />
            ),
          },
        ]
      : []),
  ]);

  const subtotales = subtotalesVigentesFacturas(facturas);

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle>Facturas del Embarque</CardTitle>
        {facturas.length > 0 && (
          <span className="text-body-sm text-muted-foreground tabular-nums">
            {facturas.length} factura{facturas.length === 1 ? "" : "s"}
            {subtotales.length > 0 && <> · Vigentes: {subtotales.join(" · ")}</>}
          </span>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {facturas.length === 0 ? (
          <EmptyStateInline icon={Receipt} density="compact" className="py-4 [&>p]:text-body-sm"
            message="No hay facturas generadas para este embarque." />
        ) : <DataTable
          columns={columns}
          data={facturas}
          rowKey={(f) => f.id}
          density={TABLE_DENSITY.embebida}
          getRowHref={canVerFacturacion ? (f) => `/facturacion/${f.id}` : undefined}
          getRowAriaLabel={canVerFacturacion ? (f) => `Ver factura ${f.numero}` : undefined}
          rowClassName={canVerFacturacion ? () => "cursor-pointer hover:bg-muted/40" : undefined}
          emptyIcon={Receipt}
          emptyMessage="No hay facturas generadas para este embarque."
        />}
      </CardContent>
    </Card>
  );
}
