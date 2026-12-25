/**
 * Bloque del reporte de cartera: KPIs por cubeta + tabla de facturas.
 */
import { Card, CardContent } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/constants/routes";
import { carteraColumns, type NaturalezaCartera } from "@/features/reportes/cartera/components/carteraColumns";
import { CarteraBloqueMobileCard } from "./CarteraBloqueMobileCard";
import {
  BUCKET_AGING_LABELS,
  type FilaCartera,
  type TotalBucket,
  type TotalesCartera,
} from "@/features/reportes/cartera/domain/agingCartera";

interface Props {
  titulo: string;
  etiquetaContraparte: string;
  naturaleza?: NaturalezaCartera;
  filas: FilaCartera[];
  buckets: TotalBucket[];
  total: TotalesCartera;
  busquedaActiva?: boolean;
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
}

export function CarteraBloque({
  titulo, etiquetaContraparte, naturaleza = "cxc", filas, buckets, total, busquedaActiva, isLoading, isError, onRetry,
}: Props) {
  const sinResumen = isLoading || isError;
  return (
    <section className="space-y-3">
      <SectionHeading
        className="flex-col md:flex-row"
        actions={
          !sinResumen && <p className="text-label text-muted-foreground">
            {busquedaActiva && "Saldos de coincidencias · "}
            {total.conteo} factura(s) · {formatCurrency(total.mxnCorte, "MXN")} al corte ·
            {" "}dif. cambiaria {formatCurrency(total.diferencia, "MXN")}
          </p>
        }
      >
        {titulo}
      </SectionHeading>

      {!sinResumen && <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
        {buckets.map((b) => (
          <Card key={b.bucket}>
            <CardContent className="p-3">
              <p className="text-label text-muted-foreground">{BUCKET_AGING_LABELS[b.bucket]}</p>
              <p
                className={cn(
                  "mt-1 text-kpi tabular-nums",
                  b.bucket === "mas_90" || b.bucket === "d_61_90"
                    ? "text-destructive"
                    : "text-foreground",
                )}
              >
                {formatCurrency(b.mxnCorte, "MXN")}
              </p>
              <p className="text-2xs text-muted-foreground">{b.conteo} factura(s)</p>
            </CardContent>
          </Card>
        ))}
      </div>}

      <ResponsiveDataTable
        columns={carteraColumns(etiquetaContraparte, naturaleza)}
        data={sinResumen ? [] : filas}
        rowKey={(f) => f.id}
        getRowHref={(f) =>
          naturaleza === "cxp" ? `${ROUTES.COMPRAS_FACTURAS}/${f.id}` : `${ROUTES.FACTURACION}/${f.id}`
        }
        getRowAriaLabel={(f) => `Abrir factura ${f.folio} de ${f.contraparte}`}
        density={TABLE_DENSITY.listado}
        striped
        stickyHeader
        isLoading={isLoading}
        isError={isError}
        onRetry={onRetry}
        emptyMessage="Sin saldos pendientes con estos filtros."
        mobileCard={(row) => (
          <CarteraBloqueMobileCard row={row} etiquetaContraparte={etiquetaContraparte} naturaleza={naturaleza} />
        )}
      />
    </section>
  );
}
