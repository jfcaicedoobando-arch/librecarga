/**
 * Bloque "Aplicado a" del panel Detalle del pago (Tesorería):
 * tabla de facturas a las que se aplicó el pago y su saldo restante.
 */
import { Link } from "react-router";
import { Table, TableBody, TableHeader, TableCell } from "@/components/ui/table";
import { DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency, formatDate } from "@/lib/formatters";
import {
  rutaAplicacion, saldoAplicacion, totalAplicado, type AplicacionPago,
} from "@/features/tesoreria/domain/pagoDetalle";

export function BloqueAplicaciones({ aplicaciones }: { aplicaciones: AplicacionPago[] }) {
  if (aplicaciones.length === 0) {
    return (
      <section className="space-y-2">
        <SectionHeading as="h3" variant="subsection">Aplicado a</SectionHeading>
        <p className="rounded-md border border-dashed p-3 text-body text-muted-foreground">
          Todavía no se aplica a ninguna factura. Aplícalo desde el detalle de la factura del proveedor.
        </p>
      </section>
    );
  }

  return (
    <section className="space-y-2">
      <SectionHeading
        as="h3"
        variant="subsection"
        actions={aplicaciones.length > 1 && aplicaciones.every(a => a.moneda === aplicaciones[0].moneda) &&
          <span className="text-body-sm text-muted-foreground tabular-nums">
            Total aplicado {formatCurrency(totalAplicado(aplicaciones), aplicaciones[0].moneda)}
          </span>
        }
      >
        Aplicado a {aplicaciones.length === 1 ? "1 factura" : `${aplicaciones.length} facturas`}
      </SectionHeading>
      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <DetailTableRow hoverable={false}>
              <DetailTableHead>Factura</DetailTableHead>
              <DetailTableHead className="text-right">Aplicado</DetailTableHead>
              <DetailTableHead className="text-right">Saldo actual</DetailTableHead>
            </DetailTableRow>
          </TableHeader>
          <TableBody>
            {aplicaciones.map((a) => (
              <DetailTableRow key={`${a.documento_id}-${a.pago_id ?? a.fecha_aplicacion ?? ""}`}>
                <TableCell className="align-top">
                  <Link
                    to={rutaAplicacion(a) + (a.documento_tipo === "proveedor" ? "?tab=pagos" : "")}
                    className={`inline-flex min-h-11 items-center text-body font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0${a.folio ? " font-mono" : ""}`}
                  >
                    {a.folio ?? "Sin folio"}
                  </Link>
                  {a.embarque_id ? (
                    <Link
                      to={`/embarques/${a.embarque_id}`}
                      className="inline-flex min-h-11 items-center text-label text-muted-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
                    >
                      Ver embarque
                    </Link>
                  ) : null}
                  {a.fecha_aplicacion ? (
                    <p className="text-label text-muted-foreground">
                      Aplicado el {formatDate(a.fecha_aplicacion)}
                    </p>
                  ) : null}
                </TableCell>
                <TableCell className="text-right align-top tabular-nums">
                  {formatCurrency(a.monto_aplicado, a.moneda)}
                </TableCell>
                <TableCell className="text-right align-top tabular-nums text-muted-foreground">
                  {formatCurrency(saldoAplicacion(a), a.moneda)}
                </TableCell>
              </DetailTableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
