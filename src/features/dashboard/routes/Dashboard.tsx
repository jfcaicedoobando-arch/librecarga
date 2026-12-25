import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertTriangle, Hand } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Seo } from "@/components/shared/Seo";

import { DashboardStatusCards } from "@/features/dashboard/components/DashboardStatusCards";
import { AlertasDemoraCard } from "@/features/dashboard/components/AlertasDemoraCard";
import { ProximosArribosCard } from "@/features/dashboard/components/ProximosArribosCard";
import { ProfitTable } from "@/features/dashboard/components/ProfitTable";
import { EmbarquesActivosTable } from "@/features/dashboard/components/EmbarquesActivosTable";
import { CargasActivasClienteCard } from "@/features/dashboard/components/CargasActivasClienteCard";
import { MiOperacionSection } from "@/features/dashboard/components/operador/MiOperacionSection";
import { useDashboardController, type DashboardScope } from "@/features/dashboard/hooks/useDashboardController";
import { useMisCotizacionesPendientesReaprobacion } from "@/features/cotizacion/hooks/usePendientesReaprobacion";
import { useAuth } from "@/lib/contexts/AuthContext";
import { FinanceDashboard } from "@/features/dashboard/finance/FinanceDashboard";
import { PageContainer } from "@/components/shared/PageContainer";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { GuiaPrimerosPasos } from "@/features/dashboard/components/primeros-pasos/GuiaPrimerosPasos";

const ROLES_FINANCIEROS = new Set([
  "contador",
  "tesorero",
  "ejecutivo_cobranza",
  "auxiliar_contable",
]);

export default function Dashboard() {
  const { effectiveRole } = useAuth();
  return (
    <PageContainer>
      <Seo title="Inicio · Libre Carga" description="Resumen operativo y comercial de tus embarques." />
      <GuiaPrimerosPasos recordarApertura />
      {effectiveRole && ROLES_FINANCIEROS.has(effectiveRole) ? <FinanceDashboard /> : <OperationalDashboard />}
    </PageContainer>
  );
}

function OperationalDashboard() {
  const { effectiveRole } = useAuth();
  const rutaResumenEmbarques = effectiveRole === "vendedor" ? "/operaciones" : "/embarques";
  const {
    scope, setScope, showScopeToggle, operadorEmail,
    isOperador, canViewFinancials, hideFinancials, isLoading, isError, refetch,
    isLoadingDetails, isErrorDetails, refetchDetails,
    cargasPorCliente, cargasActivasTotal, scoped, saludo, hoyStr,
  } = useDashboardController();
  const { data: misReaprob = 0 } = useMisCotizacionesPendientesReaprobacion();


  return (
    <div className="space-y-6 short:space-y-4">
      <PageHeader

        title={
          <span className="inline-flex items-center gap-2">
            {saludo}
            <Hand className="h-6 w-6 text-warning" aria-hidden="true" />
          </span>
        }

        description={hoyStr}
        actions={
          <Badge variant="secondary" className="text-body-sm w-fit tabular-nums">
            {scoped.totalActivos} {scoped.totalActivos === 1 ? "embarque activo" : "embarques activos"}
          </Badge>
        }
      />

      {showScopeToggle && (
        <Tabs value={scope} onValueChange={(v) => setScope(v as DashboardScope)}>
          <TabsList variant="vista" className="grid w-full sm:w-auto grid-cols-2 h-auto">
            <TabsTrigger variant="vista" value="mios" disabled={!operadorEmail} className="min-h-10 sm:min-h-8">Míos</TabsTrigger>
            <TabsTrigger variant="vista" value="todos" className="min-h-10 sm:min-h-8">Todos</TabsTrigger>
          </TabsList>
        </Tabs>
      )}
      {misReaprob > 0 && (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>
            Tienes {misReaprob} {misReaprob === 1 ? "cotización pendiente" : "cotizaciones pendientes"} de reaprobación
          </AlertTitle>
          <AlertDescription>
            Revisa los cambios de tarifa antes de continuar con el embarque.{" "}
            <Link to="/cotizaciones?reaprobacion=pendiente" className="underline font-medium">
              Ver mis cotizaciones pendientes de reaprobación
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <CargaGuard
        isLoading={isLoading}
        isError={isError}
        onRetry={() => refetch()}
        errorTitle="No pudimos cargar el dashboard"
        errorDescription="Revisa tu conexión e intenta de nuevo."
      >
      {isOperador && (
        <MiOperacionSection
          alertasDemora={scoped.alertasDemora}
          proximosArribos={scoped.proximosArribos}
          isLoading={isLoading}
        />
      )}



      <DashboardStatusCards
        conteoPorEstado={scoped.conteoPorEstado}
        totalActivos={scoped.totalActivos}
        isLoading={isLoading}
        arribosEsteMes={scoped.arribosEsteMes}
        hideFinancials={hideFinancials}
        rutaEmbarques={rutaResumenEmbarques}
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 sm:gap-6 items-start">
        <AlertasDemoraCard alertas={scoped.alertasDemora} isLoading={isLoading} rutaVerMas={rutaResumenEmbarques} />
        <ProximosArribosCard arribos={scoped.proximosArribos} isLoading={isLoading} rutaVerMas={rutaResumenEmbarques} />
      </div>

      {scope === "todos" && (
        <CargasActivasClienteCard
          data={cargasPorCliente}
          isLoading={isLoading}
          totalActivosGlobal={cargasActivasTotal}
        />
      )}

      {canViewFinancials && (
        <ProfitTable embarques={scoped.profitArribosEsteMes} isLoading={isLoading} />
      )}

      <CargaGuard
        isLoading={isLoadingDetails}
        isError={isErrorDetails}
        onRetry={() => refetchDetails()}
        errorTitle="No pudimos cargar los embarques del próximo mes"
      >
        <EmbarquesActivosTable
          embarques={scoped.embarquesMesSiguiente}
          resumen={scoped.resumenMesSiguiente}
          isLoading={isLoading || isLoadingDetails}
          hideFinancials={hideFinancials}
        />
      </CargaGuard>
      </CargaGuard>
    </div>
  );
}
