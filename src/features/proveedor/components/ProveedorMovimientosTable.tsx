import { useEffect, useMemo, useState } from "react";
import { FileX } from "lucide-react";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatDate } from "@/lib/formatters";
import EmptyState from "@/components/empty/EmptyState";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import type { MovimientoConSaldo } from "@/features/proveedor/domain/movimientosProveedor";
import { movimientosProveedorColumns } from "./proveedorMovimientosColumns";

interface Props {
  movimientos: MovimientoConSaldo[];
}

const DEFAULT_PAGE_SIZE = 50;
const PAGE_SIZE_OPTIONS = [25, 50, 100, 200];

/**
 * Ola 2 — Estado de cuenta cronológico: cargos (facturas del proveedor),
 * abonos (pagos y notas de crédito) y saldo corrido por moneda.
 */
export function ProveedorMovimientosTable({ movimientos }: Props) {
  type Mov = MovimientoConSaldo & { __idx?: number };
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);

  // El rango de fechas o los filtros cambian el total de movimientos: regresar
  // a la primera página para no mostrar una página vacía o desfasada.
  useEffect(() => { setPage(0); }, [movimientos]);

  const filas: Mov[] = useMemo(
    () => movimientos.map((m, i) => ({ ...m, __idx: i })),
    [movimientos],
  );

  const totalPages = Math.max(1, Math.ceil(filas.length / pageSize));
  const pageIndex = Math.min(page, totalPages - 1);
  const pageItems = useMemo(
    () => filas.slice(pageIndex * pageSize, (pageIndex + 1) * pageSize),
    [filas, pageIndex, pageSize],
  );

  const cols: ColumnDef<Mov, unknown>[] = defineColumns<Mov>(movimientosProveedorColumns<Mov>());

  return (
    <ResponsiveDataTable
      columns={cols}
      data={pageItems}
      rowKey={(m) => `${m.tipo}-${m.ref_id}-${m.__idx}`}
      getRowHref={(m) =>
        m.tipo === "Factura"
          ? `/compras/facturas/${m.ref_id}`
          : m.embarque_id
            ? `/embarques/${m.embarque_id}`
            : null
      }
      getRowAriaLabel={(m) =>
        m.tipo === "Factura"
          ? `Ver factura ${m.folio}`
          : `Ver embarque ${m.expediente}: ${m.tipo} ${m.folio}`
      }
      density={TABLE_DENSITY.embebida}
      pagination={{
        page: pageIndex,
        totalPages,
        onPageChange: setPage,
        pageSize,
        onPageSizeChange: (s: number) => { setPageSize(s); setPage(0); },
        pageSizeOptions: PAGE_SIZE_OPTIONS,
        total: filas.length,
      }}
      mobileCard={(m) => (
        <div className="space-y-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-mono text-body font-medium">{m.folio}</p>
              <p className="text-label tabular-nums text-muted-foreground">
                {formatDate(m.fecha)}{m.expediente ? <>{" · "}<span className="font-mono">{m.expediente}</span></> : ""}
              </p>
            </div>
            <Badge variant="outline">{m.tipo}</Badge>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-label tabular-nums">
            {m.cargo > 0 && <span>Cargo: {formatCurrency(m.cargo, m.moneda)}</span>}
            {m.abono > 0 && <span className="text-success">Abono: {formatCurrency(m.abono, m.moneda)}</span>}
            <span className="ml-auto font-semibold">Saldo: {formatCurrency(m.saldo, m.moneda)}</span>
          </div>
        </div>
      )}
      emptyState={
        <div className="p-6">
          <EmptyState
            icon={FileX}
            title="Sin movimientos en el periodo"
            description="Ajusta el rango de fechas o captura la primera factura de este proveedor."
          />
        </div>
      }
    />
  );
}
