/**
 * Columnas de la tabla de movimientos bancarios en /tesoreria/conciliacion.
 * Extraído de `TesoreriaConciliacion.tsx` (v13.317.9).
 */
import { estadoAuxiliar } from "@/features/tesoreria/domain/conciliacionPago";
import { EstadoVinculoMovimiento } from "../../components/EstadoVinculoMovimiento";
import type { VinculoPdfMovimiento } from "../../hooks/useVinculosPdfPorMovimiento";
import { Hint } from "@/components/shared/Hint";
import { BotonVerPago } from "@/features/tesoreria/components/BotonVerPago";
import type { RefPago } from "@/features/tesoreria/domain/pagoDetalle";
import { limpiarConceptoBancario } from "@/features/tesoreria/domain/conceptoBancario";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import type { MovimientoBBVA } from "@/features/tesoreria/services";

/**
 * Factory de columnas: recibe el callback que abre el detalle del pago para
 * permitir el drill-down directo desde el renglón (v13.463.0).
 */
export function crearMovimientoColumns(
  onVerPago: (ref: RefPago) => void,
  moneda: string = "MXN",
  vinculos?: ReadonlyMap<string, VinculoPdfMovimiento>,
): ColumnDef<MovimientoBBVA, unknown>[] {
  return defineColumns<MovimientoBBVA>([
  {
    id: "fecha",
    header: "Fecha",
    accessorFn: (m) => m.fecha,
    cell: ({ row }) => (
      <span className="whitespace-nowrap text-body-sm tabular-nums">{formatDate(row.original.fecha)}</span>
    ),
  },
  {
    id: "concepto",
    header: "Concepto",
    accessorFn: (m) => limpiarConceptoBancario(m.concepto),
    cell: ({ row }) => {
      const concepto = limpiarConceptoBancario(row.original.concepto);
      return (
        <Hint label={concepto}>
          <span className="line-clamp-2 max-w-[280px] whitespace-normal break-words">
            {concepto}
          </span>
        </Hint>
      );
    },
  },
  {
    id: "cargo",
    header: "Cargo",
    accessorFn: (m) => m.cargo,
    meta: { align: "right" },
    cell: ({ row }) => (
      <span className="tabular-nums text-destructive">
        {Number(row.original.cargo) > 0 ? formatCurrency(Number(row.original.cargo), moneda) : ""}
      </span>
    ),
  },
  {
    id: "abono",
    header: "Abono",
    accessorFn: (m) => m.abono,
    meta: { align: "right" },
    cell: ({ row }) => (
      <span className="tabular-nums text-success">
        {Number(row.original.abono) > 0 ? formatCurrency(Number(row.original.abono), moneda) : ""}
      </span>
    ),
  },
  {
    id: "estado",
    header: "Estado",
    accessorFn: (m) => estadoAuxiliar(m),
    meta: { width: "w-40" },
    cell: ({ row }) => (
      <EstadoVinculoMovimiento pagos movimiento={row.original} vinculo={vinculos?.get(row.original.id)} />
    ),
  },
    {
      id: "acciones",
      header: "Origen",
      enableSorting: false,
      meta: { width: "w-[104px]", align: "right" },
      cell: ({ row }) => <BotonVerPago movimiento={row.original} onVerPago={onVerPago} />,
    },
  ]);
}
