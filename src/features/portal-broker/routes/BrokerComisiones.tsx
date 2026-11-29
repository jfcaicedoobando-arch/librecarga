/** Portal de Brokers · Comisiones: totales y estatus de cada comisión (sólo lectura). */
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DataTable, defineColumns } from "@/components/shared/DataTable";
import { dateColumn, moneyColumn } from "@/components/shared/dataTable/columnBuilders";
import { useDocumentTitle } from "@/hooks/shared";
import { formatCurrency } from "@/lib/formatters/numbers";
import type { ComisionBrokerFila } from "../services/brokerPortal";
import { estatusVisible, totalesComisiones } from "../domain/totalesComisiones";
import { useMisComisionesBroker } from "../hooks/useBrokerPortal";
import { DesgloseComisionBroker } from "../components/DesgloseComisionBroker";

function badgeVariant(estatus: string) {
  if (estatus === "Pagada") return "default";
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
  const q = useMisComisionesBroker();
  const filas = q.data ?? [];
  const t = totalesComisiones(filas);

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
          <Total label="Pendiente (devengada)" monto={t.pendiente} isLoading={q.isLoading} />
          <Total label="Liquidada por pagar" monto={t.liquidado} isLoading={q.isLoading} />
          <Total label="Pagada" monto={t.pagado} isLoading={q.isLoading} />
        </div>
        <DataTable
          columns={columns}
          data={filas}
          isLoading={q.isLoading}
          rowKey={(f) => f.id}
          emptyIcon={Wallet}
          emptyMessage="Aún no tienes comisiones."
          emptyHint="Las comisiones se generan y actualizan conforme tus clientes pagan sus facturas."
        />
      </CargaGuard>
    </div>
  );
}
