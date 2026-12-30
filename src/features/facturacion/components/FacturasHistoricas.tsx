import { Link } from "react-router";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { useFacturasHistoricas } from "../hooks/useFacturasHistoricas";

const estado = { ausente: "Folio recuperado", incompleta: "Importe recuperado", coincide: "Coincide" };

export function FacturasHistoricas({ cliente, empresa }: { cliente: string; empresa: string }) {
  const { data, isError, refetch, isFetching } = useFacturasHistoricas(cliente, empresa);
  if (isError) return <ErrorStateInline title="No se pudieron cargar las facturas del ERP anterior"
    message="Vuelve a consultar las fichas de respaldo." onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data?.length) return null;
  return <section className="lc-section space-y-2">
    <SectionHeading>Facturas del ERP anterior</SectionHeading>
    <p className="text-body-sm text-muted-foreground">Estas fichas respaldan cobros ya registrados. Conservan la venta original.</p>
    {data.map(f => <details key={f.id} className="space-y-2 border-t pt-2">
      <summary className="cursor-pointer font-medium">
        {f.folio} · {formatCurrency(f.total, f.moneda)} · {estado[f.estado]}
      </summary>
      <p className="text-body-sm">{formatDate(f.fecha)} · Subtotal {formatCurrency(f.subtotal, f.moneda)}
        {" · IVA "}{formatCurrency(f.iva, f.moneda)} · TC {f.tc}</p>
      <p className="break-all text-body-sm">UUID {f.uuid}</p>
      {f.factura && f.totalMigrado !== null && <Link className="text-primary underline" to={`/facturacion/${f.factura}`}>
        Ver registro migrado de {formatCurrency(f.totalMigrado, f.moneda)}
      </Link>}
    </details>)}
  </section>;
}
