/**
 * Columnas del estado de cuenta bancario (v13.450.0).
 * Formato tipo extracto bancario: salida, entrada y saldo corrido.
 */
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { BotonVerPago } from "@/features/tesoreria/components/BotonVerPago";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import type { MovimientoEstadoCuenta } from "@/features/tesoreria/domain/estadoCuenta";
import { Hint } from "@/components/shared/Hint";
import { ConceptoCobro } from "../../components/ConceptoCobro";
import type { VinculoPdfMovimiento } from "@/features/tesoreria/hooks/useVinculosPdfPorMovimiento";
import { EstadoVinculoMovimiento } from "../../components/EstadoVinculoMovimiento";

export function estadoCuentaColumns(
  moneda: string,
  onVerPago: (ref: RefPago) => void,
  vinculosPdf?: ReadonlyMap<string, VinculoPdfMovimiento>,
  cierres?: ReadonlySet<string>,
): ColumnDef<MovimientoEstadoCuenta, unknown>[] {
  return defineColumns<MovimientoEstadoCuenta>([
    {
      id: "fecha",
      header: "Fecha",
      accessorFn: (m) => m.fecha,
      meta: { width: "w-28" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-body-sm tabular-nums">{formatDate(row.original.fecha)}</span>
      ),
    },
    {
      id: "concepto",
      header: "Concepto / Referencia",
      accessorFn: (m) => m.concepto ?? "",
      cell: ({ row }) => (
        <div className="max-w-[320px]">
          <ConceptoCobro concepto={row.original.concepto} cobro={row.original.cobroVigente}>
            <Hint label={row.original.concepto ?? ""}>
              <span className="line-clamp-2 min-w-32 whitespace-normal break-words">
                {row.original.concepto ?? "—"}
              </span>
            </Hint>
          </ConceptoCobro>
          {row.original.referencia ? (
            <span className="block truncate text-label text-muted-foreground">
              Ref. <span className="font-mono">{row.original.referencia}</span>
            </span>
          ) : null}
        </div>
      ),
    },
    {
      id: "salida",
      header: "Salida",
      accessorFn: (m) => m.cargo,
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums text-destructive">
          {row.original.cargo > 0 ? formatCurrency(row.original.cargo, moneda) : ""}
        </span>
      ),
    },
    {
      id: "entrada",
      header: "Entrada",
      accessorFn: (m) => m.abono,
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums text-success">
          {row.original.abono > 0 ? formatCurrency(row.original.abono, moneda) : ""}
        </span>
      ),
    },
    {
      id: "saldo",
      header: "Saldo del auxiliar",
      accessorFn: (m) => m.saldo_corrido,
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums font-medium">
          {formatCurrency(row.original.saldo_corrido, moneda)}
          {cierres?.has(row.original.id) && <strong className="block text-label">Cierre del día</strong>}
        </span>
      ),
    },
    {
      id: "estado",
      header: "Estado",
      accessorFn: (m) => vinculosPdf?.get(m.id)?.estado ?? estadoAuxiliar(m),
      meta: { width: "w-40" },
      cell: ({ row }) => (
        <EstadoVinculoMovimiento movimiento={row.original} vinculo={vinculosPdf?.get(row.original.id)} />
      ),
    },
    {
      id: "acciones",
      header: "Pago",
      enableSorting: false,
      meta: { width: "w-[104px]", align: "right" },
      cell: ({ row }) => <BotonVerPago movimiento={row.original} onVerPago={onVerPago} />,
    },
  ]);
}
