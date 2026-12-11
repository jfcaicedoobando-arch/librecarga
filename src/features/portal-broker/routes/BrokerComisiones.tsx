/** Portal de Brokers · Comisiones: totales y estatus de cada comisión (sólo lectura). */
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { defineColumns } from "@/components/shared/DataTable";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { dateColumn, moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { useDocumentTitle } from "@/hooks/shared";
import { formatDate } from "@/lib/formatters";
import { formatCurrency } from "@/lib/formatters/numbers";
import type { ComisionBrokerFila } from "../services/brokerPortal";
import { estatusVisible } from "../domain/totalesComisiones";
import { useMisComisionesBroker } from "../hooks/useBrokerPortal";
import { DesgloseComisionBroker } from "../components/DesgloseComisionBroker";

function badgeVariant(estatus: string) {
  if (estatus === "Pagada") return "success";
  if (estatus === "Liquidada") return "secondary";
  return "outline";
}

const columns = defineColumns<ComisionBrokerFila>([
  dateColumn({ accessor: (f) => f.fecha }),
  { id: "cliente", header: "Cliente", cell: ({ row: { original: f } }) => (
    <>{f.empresa}<span className="block text-body-sm text-muted-foreground">{f.organizacion}</span></>
  ) },
  { id: "factura", header: "Factura", cell: ({ row }) => row.original.factura || "—" },
  { id: "desglose", header: "Cálculo por servicio (USD)", enableSorting: false, cell: ({ row }) => <DesgloseComisionBroker desglose={row.original.desglose} /> },
  moneyColumn({ header: "Comisión (MXN)", accessor: (f) => Number(f.comision_mxn) }),
  { id: "estado", header: "Estatus", cell: ({ row }) => {
    const estatus = estatusVisible(row.original);
    return <Badge variant={badgeVariant(estatus)}>{estatus}</Badge>;
  } },
]);

function Total({ label, monto, isLoading }: { label: string; monto: number; isLoading: boolean }) {
  return (
    <Card>
      <CardContent className="p-4 space-y-1">
        <p className="text-body-sm text-muted-foreground">{label}</p>
        {isLoading ? (
          <Skeleton className="h-7 w-32" />
        ) : (
          <p className="text-h4 tabular-nums">{formatCurrency(monto, "MXN")}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default function BrokerComisiones() {
  useDocumentTitle("Mis comisiones");
  const { consulta: q, pagination } = useMisComisionesBroker();
  const filas = q.data?.filas ?? [];
  const t = q.data?.totales;

  return (
    <div className="space-y-4">
      <PageHeader
        icon={<Wallet className="h-6 w-6 text-primary" />}
        title="Mis comisiones"
        description="Por servicio: ganancia en USD menos 150 USD por operación, por el % del tabulador o el mínimo garantizado. Se ganan conforme el cliente paga."
      />
      <CargaGuard isLoading={q.isLoading} isError={q.isError} onRetry={q.refetch}
        errorTitle="No se pudieron cargar tus comisiones" errorDescription="Revisa tu conexión y vuelve a intentar.">
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-3">
          <Total label="Pendiente (devengada)" monto={t?.pendiente ?? 0} isLoading={!t} />
          <Total label="Liquidada por pagar" monto={t?.liquidado ?? 0} isLoading={!t} />
          <Total label="Pagada" monto={t?.pagado ?? 0} isLoading={!t} />
          {t?.recuperar !== undefined && <Total label="Por recuperar de lo pagado" monto={t.recuperar} isLoading={false} />}
        </div>
        <ResponsiveDataTable
          columns={columns}
          data={filas}
          pagination={pagination}
          isLoading={q.isLoading}
          rowKey={(f) => f.id}
          emptyState={(
            <EmptyStateInline
              icon={Wallet}
              message="Aún no tienes comisiones."
              hint="Las comisiones se generan y actualizan conforme tus clientes pagan sus facturas."
            />
          )}
          mobileCard={(f) => {
            const estatus = estatusVisible(f);
            return (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-medium text-body truncate">{f.empresa}</p>
                    <p className="text-body-sm text-muted-foreground truncate">{f.organizacion}</p>
                  </div>
                  <Badge variant={badgeVariant(estatus)} className="shrink-0">{estatus}</Badge>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm">
                  <span className="text-muted-foreground">
                    {f.fecha ? formatDate(f.fecha) : "—"} · Factura: <span className="font-mono text-foreground">{f.factura || "—"}</span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatCurrency(Number(f.comision_mxn), "MXN")}</span>
                </div>
                <DesgloseComisionBroker desglose={f.desglose} />
              </div>
            );
          }}
        />
      </CargaGuard>
    </div>
  );
}
