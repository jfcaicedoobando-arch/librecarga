/**
 * Columnas de la tabla Cartera (`/facturacion/cartera`).
 * v13.313.1: agregada columna de acción "Recordatorio".
 * v13.491.0: selección y folio viven en `carteraColumns.selection.tsx`.
 */
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Mail } from "lucide-react";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { dateColumn, moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { formatDate } from "@/lib/formatters";
import { COL_W } from "@/components/shared/dataTable/columnWidths";
import { buildCarteraSelectionColumns } from "./carteraColumns.selection";
import { diasVencidoCartera } from "./carteraDias";
import type { CarteraRow } from "./carteraColumns.types";
import { Hint } from "@/components/shared/Hint";

export type { CarteraRow };

export function buildCarteraColumns(onRecordatorio?: (row: CarteraRow) => void): ColumnDef<CarteraRow, unknown>[] {
  return defineColumns<CarteraRow>([
    ...buildCarteraSelectionColumns(),




    {
      id: "cliente",
      header: "Cliente",
      accessorFn: (r) => r.cliente_nombre ?? "",
      enableSorting: true,
      meta: { width: COL_W.ruta, className: "max-w-[240px] truncate" },
      cell: ({ row }) => (
        <Hint label={row.original.cliente_nombre ?? undefined}>
          <span>{row.original.cliente_nombre ?? "—"}</span>
        </Hint>
      ),
    },
    {
      id: "embarque",
      header: "Embarque",
      enableSorting: false,
      meta: { width: COL_W.monto, className: "font-mono text-label hidden md:table-cell", headerClassName: "hidden md:table-cell" },
      cell: ({ row }) => row.original.expediente ?? "—",
    },
    {
      ...dateColumn<CarteraRow>({
        id: "vencimiento",
        header: "Vencimiento",
        accessor: (r) => r.fecha_vencimiento,
      }),
      meta: { width: COL_W.fecha, className: "text-label whitespace-nowrap" },
    },
    {
      id: "dias",
      header: "Días vencido",
      accessorFn: (r) => diasVencidoCartera(r.fecha_vencimiento, r.dias_vencido),
      enableSorting: true,
      meta: { width: COL_W.monto, align: "center", className: "whitespace-nowrap" },
      cell: ({ row }) => {
        // UIA-07: recalculado en cliente (la RPC desplegada puede ser pre-N9 y
        // clampear a 0, mostrando "Vence hoy" en facturas por vencer).
        const d = diasVencidoCartera(row.original.fecha_vencimiento, row.original.dias_vencido);
        if (d > 0) return <Badge variant="destructive">Vencida {d}d</Badge>;
        // B-019 (v13.320.42): antes decíamos "Por vencer 0d" cuando vence hoy —
        // era ambiguo (¿ya venció? ¿faltan 0 días?). Ahora "Vence hoy" es literal.
        if (d === 0) return <Badge variant="secondary">Vence hoy</Badge>;
        if (d >= -7) return <Badge variant="secondary">Vence en {Math.abs(d)}d</Badge>;
        return <Badge variant="outline">Vence en {Math.abs(d)}d</Badge>;
      },

    },
    {
      ...moneyColumn<CarteraRow>({
        id: "total",
        header: "Total",
        accessor: (r) => Number(r.total),
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap hidden xl:table-cell", headerClassName: "hidden xl:table-cell" },
    },
    {
      ...moneyColumn<CarteraRow>({
        id: "saldo",
        header: "Saldo",
        accessor: (r) => Number(r.saldo),
        currencyAccessor: (r) => r.moneda,
      }),
      meta: { width: COL_W.monto, align: "right", className: "tabular-nums whitespace-nowrap font-semibold" },
    },
    {
      id: "ultimo",
      header: "Último contacto",
      enableSorting: false,
      meta: { width: COL_W.monto, className: "text-label hidden xl:table-cell", headerClassName: "hidden xl:table-cell" },
      cell: ({ row }) =>
        row.original.ultimo_contacto ? (
          formatDate(row.original.ultimo_contacto)
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: "acciones",
      header: "",
      enableSorting: false,
      meta: { width: COL_W.tiny, align: "right" },
      cell: ({ row }) => {
        const sinTimbrar = row.original.estado === "Borrador" || !row.original.uuid_fiscal;
        if (!onRecordatorio || sinTimbrar || row.original.en_sustitucion) return null;
        return (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Enviar recordatorio de pago para ${row.original.numero ?? ""}`}
            onClick={(e) => {
              e.stopPropagation();
              onRecordatorio(row.original);
            }}
          >
            <Mail className="h-4 w-4" />
          </Button>
        );
      },
    },
  ]);
}
