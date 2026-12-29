/**
 * Tarjeta móvil del libro maestro de pagos (/tesoreria/pagos).
 * v13.823.25: extraída para migrar la tabla de escritorio a
 * `ResponsiveDataTable`.
 */
import { Badge } from "@/components/ui/badge";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { StatusBadge } from "@/components/shared/StatusBadge";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { etiquetaTipoPagoLibro, esEntrada, estadoRepCanonico, tratamientoLibro, type PagoLibro } from "@/features/tesoreria/domain/libroPagos";
import { estadoPagoVisible } from "@/features/tesoreria/domain/conciliacionPago";

export function LibroPagosMobileCard({ row }: { row: PagoLibro }) {
  const conciliacion = estadoPagoVisible(row);
  const rep = row.tipo === "cobro" ? estadoRepCanonico(row.estado_rep) : null;
  return (
    <div className="grid min-w-0 items-start gap-2 sm:grid-cols-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-1.5">
          {row.es_ajuste ? (
            <Badge variant="outline">{etiquetaTipoPagoLibro(row)}</Badge>
          ) : (
            <>
              <StatusBadge domain="pago_tipo" status={row.tipo} />
              <span className="text-label text-muted-foreground">{etiquetaTipoPagoLibro(row)}</span>
            </>
          )}
        </div>
        <div className="font-semibold text-body wrap-anywhere">{row.contraparte ?? "—"}</div>
        <div className="text-body-sm text-muted-foreground wrap-anywhere">
          {row.documento_folio ?? (row.tipo === "anticipo" ? "Sin factura" : "—")}
        </div>
        <div className="text-label text-muted-foreground">
          {formatDate(row.fecha)}
        </div>
        <p className="text-body-sm">{tratamientoLibro(row)}
          {row.tipo === "cobro" && (row.lote_id ? " · En lote" : " · Individual")}
          {row.folio_rep && " · " + row.folio_rep}
        </p>
        <div className="flex flex-wrap gap-1">
          <StatusBadge domain="conciliacion" status={conciliacion} label={`Conciliación · ${conciliacion}`} className="whitespace-normal" />
          {rep && <StatusBadge domain="rep" status={rep} label={`REP · ${rep}`} className="whitespace-normal" />}
        </div>
      </div>
      <MoneyCell
        label={row.es_ajuste ? "Importe ajustado" : "Monto"}
        value={formatCurrency(row.monto, row.moneda)}
        highlight={tratamientoLibro(row) === "Vigente" && esEntrada(row)}
        valueClassName="whitespace-normal wrap-anywhere"
      />
      {row.moneda !== "MXN" && <p className="text-label tabular-nums text-muted-foreground wrap-anywhere">
        Equivalente en MXN · {row.monto_mxn == null ? "Sin T/C" : formatCurrency(row.monto_mxn, "MXN")}
      </p>}
    </div>
  );
}
