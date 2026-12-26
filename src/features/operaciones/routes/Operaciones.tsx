import { lazy, Suspense } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";

import { TrendingUp, AlertTriangle, Container, Ship, RefreshCw } from "lucide-react";
import { ChartSkeleton } from "@/components/shared/ChartSkeleton";
import { MAX_CONTENEDORES } from "@/features/operaciones/hooks";
import { formatCurrency, formatCurrencyCompact } from "@/lib/formatters";
import { KpiCard } from "@/components/shared/KpiCard";
import { KpiErrorCard } from "@/features/operaciones/components/KpiErrorCard";
import { PageHeader } from "@/components/shared/PageHeader";
import { DesempenoOperadores } from "@/features/operaciones/components/DesempenoOperadores";
import { useOperacionesPageController } from "@/features/operaciones/hooks";
import { useTarifasPendientesAprobacion } from "@/features/costeo/hooks/useTarifasPendientesAprobacion";
import { PageContainer } from "@/components/shared/PageContainer";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { usePermissions } from "@/hooks/shared";
import { PROFIT_READ_ROLES } from "@/lib/access/roleRouteSets";
import { hasRole } from "@/lib/access/permissionMatrix";

import { AssignedExceptions } from "@/features/contabilidad";

// Lazy: difiere recharts (~95 KB gzip) fuera del TTI.
const OperacionesTendenciaChart = lazy(
  () => import("@/features/operaciones/components/OperacionesTendenciaChart"),
);

export default function Operaciones() {
  useDocumentTitle("Operaciones");
  const { role } = usePermissions();
  const puedeVerUtilidad = hasRole(PROFIT_READ_ROLES, role);
  const {
    operadorChart, setOperadorChart,
    isLoading, isError, refetch, operadores, global,
    hoyStr, chartData,
    creadasEsteMes, llegadasEsteMes,
    balancePct, contPct, totalAlertas,
  } = useOperacionesPageController();
  const {
    data: tarifasPendientes,
    isLoading: isLoadingTarifasPendientes,
    isError: isErrorTarifasPendientes,
    refetch: refetchTarifasPendientes,
  } = useTarifasPendientesAprobacion();

  const capacidadPorcentaje = Math.min(100, Math.max(0, contPct));

  function renderTendenciaChart() {
    if (isLoading) return <ChartSkeleton height={260} />;
    return (
      <Suspense fallback={<ChartSkeleton height={260} />}>
        <OperacionesTendenciaChart data={chartData} />
      </Suspense>
    );
  }


  return (
    <PageContainer>
      <CargaGuard
        isLoading={isLoading}
        isError={isError}
        onRetry={() => refetch()}
        errorTitle="No pudimos cargar el dashboard de operaciones"
        errorDescription="Revisa tu conexión e intenta de nuevo."
      >
      {/* R221: se retiró el selector de periodo; no filtraba nada. */}
      <PageHeader
        title="Dashboard de Operaciones"
        description={hoyStr}
      />
      {role && ["gerente_operaciones", "coordinador_logistico", "operador"].includes(role) &&
        <Suspense fallback={null}><AssignedExceptions /></Suspense>}

      {/* v13.823.26 (auditoría 1280x720): grid con ancho mínimo por tarjeta
          para que el label envuelva antes de truncar ("Contenedore…",
          "Tarifas pendi…"); 5 columnas sólo cuando hay espacio real (2xl). */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-5 gap-3">
        <KpiCard label="Cargas activas" value={global.totalActivas} icon={Ship} variant="info" iconVariant="chip" loading={isLoading} />
        {/* R221: TEU real de `embarque_contenedores` (40'/45' = 2 TEU); antes contaba embarques. */}
        <KpiCard
          label="Contenedores (TEU)"
          value={`${global.totalContenedores} / ${MAX_CONTENEDORES}`}
          sublabel={`${global.totalContenedoresFisicos} contenedores físicos`}
          icon={Container}
          variant="accent"
          iconVariant="chip"
          loading={isLoading}
        >
          {!isLoading && <Progress
            aria-label="Capacidad de contenedores"
            aria-valuenow={capacidadPorcentaje}
            aria-valuetext={`${global.totalContenedores} de ${MAX_CONTENEDORES} TEU`}
            value={capacidadPorcentaje}
            className="h-1.5 mt-1.5 [&>div]:bg-kpi-accent"
          />}
        </KpiCard>
        {/* VB-28: la moneda ya la muestra el valor ("USD …"); no duplicarla en el label. */}
        {puedeVerUtilidad && (
          <KpiCard label="Utilidad" value={formatCurrencyCompact(global.totalProfit, "USD")} valueTooltip={formatCurrency(global.totalProfit, "USD")} icon={TrendingUp} variant="success" iconVariant="chip" loading={isLoading} />
        )}
        <KpiCard label="Alertas" value={totalAlertas} sublabel={totalAlertas > 0 ? `${global.totalCriticos} críticos · ${global.totalEnPuerto} en puerto` : "Sin alertas"} icon={AlertTriangle} variant={totalAlertas > 0 ? "destructive" : "default"} iconVariant="chip" loading={isLoading} />
        {isErrorTarifasPendientes ? (
          <KpiErrorCard onRetry={() => refetchTarifasPendientes()} />
        ) : (
          <KpiCard
            label="Tarifas pendientes"
            value={tarifasPendientes ?? 0}
            sublabel={(tarifasPendientes ?? 0) > 0 ? "Requieren revisión" : "Sin pendientes"}
            icon={RefreshCw}
            variant={(tarifasPendientes ?? 0) > 0 ? "destructive" : "info"}
            iconVariant="chip"
            loading={isLoading || isLoadingTarifasPendientes}
            to="/costeo/tarifas?aprobacion=borrador"
          />
        )}
      </div>

      <DesempenoOperadores operadores={operadores} isLoading={isLoading} />

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <CardTitle className="flex items-center gap-2">
              <Ship className="h-4 w-4 text-muted-foreground" />
              Tendencia de cargas
            </CardTitle>
            <Select value={operadorChart} onValueChange={setOperadorChart}>
              <SelectTrigger className="w-full sm:w-[220px]" aria-label="Operador de la tendencia">
                <SelectValue placeholder="Todos los operadores" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todos los operadores</SelectItem>
                {operadores.map((op) => <SelectItem key={op.nombre} value={op.nombre}>{op.nombre}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
            <div className="rounded-lg bg-kpi-info-soft p-3 text-center">
              <p className="text-label text-kpi-info font-medium">ETD este mes</p>
              <p className="text-kpi text-kpi-info tabular-nums">{creadasEsteMes}</p>
            </div>
            <div className="rounded-lg bg-kpi-success-soft p-3 text-center">
              <p className="text-label text-kpi-success font-medium">Llegadas este mes</p>
              <p className="text-kpi text-kpi-success tabular-nums">{llegadasEsteMes}</p>
            </div>
            <div className="rounded-lg bg-kpi-accent p-3 text-center">
              <p className="text-label text-primary-foreground/80 font-medium">Activas hoy · toda la organización</p>
              <p className="text-kpi text-primary-foreground tabular-nums">{global.activasHoy}</p>
            </div>
          </div>

          {renderTendenciaChart()}

          <Separator className="my-4" />
          <BalanceCargas balancePct={balancePct} />
        </CardContent>
      </Card>
      </CargaGuard>
    </PageContainer>
  );
}

function BalanceCargas({ balancePct }: { balancePct: number | null }) {
  const valorVisual = Math.min(balancePct ?? 0, 100);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="text-label text-muted-foreground whitespace-nowrap">Balance ETD/llegadas</span>
      {balancePct === null ? (
        <span className="text-label text-muted-foreground">Sin ETD este mes</span>
      ) : (
        <>
          <Progress aria-label="Balance ETD/llegadas" aria-valuenow={valorVisual} aria-valuetext={`${balancePct}%`} value={valorVisual}
            className={`h-2 min-w-[140px] flex-1 ${balancePct >= 100 ? "[&>div]:bg-success" : "[&>div]:bg-warning"}`} />
          <span className="text-label font-medium tabular-nums">{balancePct}%</span>
        </>
      )}
    </div>
  );
}
