import { useParams } from "react-router";
import { PageContainer } from "@/components/shared/PageContainer";
import { DetailHeader } from "@/components/shared/DetailHeader";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useVolver } from "@/hooks/shared/useVolver";
import { Wallet } from "lucide-react";
import { EstadoCuentaModule } from "../components/EstadoCuentaModule";
import { EstadoCuentaHeaderCard } from "../components/EstadoCuentaHeaderCard";
import { useClienteFichaEstadoCuenta } from "../hooks/useClienteFichaEstadoCuenta";
import { useEstadoCuentaDateRange } from "../hooks/useEstadoCuentaDateRange";
import { ErrorState } from "@/components/shared/states/ErrorState";

export default function EstadoCuentaInterno() {
  const { clienteId = "" } = useParams<{ clienteId: string }>();
  const { data: ficha, isLoading, isError, refetch } = useClienteFichaEstadoCuenta(clienteId || undefined);
  const { desde, hasta } = useEstadoCuentaDateRange("30d");
  const { canEnviarEstadoCuenta } = usePermissions();
  const volver = useVolver(`/clientes/${clienteId}`);

  return (
    <PageContainer width="wide">
      <DetailHeader
        backTo={volver}
        backLabel="Volver a Cliente"
        icon={<Wallet className="h-6 w-6 shrink-0 text-accent" />}
        title="Estado de cuenta"
        subtitle="Movimientos, saldos y anticipos del cliente."
      />

      {isError && (
        <ErrorState className="mb-4" onRetry={() => void refetch()} />
      )}

      <EstadoCuentaModule
        clienteIds={clienteId ? [clienteId] : []}
        facturaHrefBase="/facturacion"
        puedeEnviarCorreo={canEnviarEstadoCuenta}
        identidad={
          <EstadoCuentaHeaderCard
            nombre={ficha?.nombre}
            rfc={ficha?.rfc}
            diasCredito={ficha?.dias_credito}
            limiteCreditoMxn={ficha?.limite_credito_mxn}
            desde={desde}
            hasta={hasta}
            loading={isLoading}
          />
        }
      />
    </PageContainer>
  );
}
