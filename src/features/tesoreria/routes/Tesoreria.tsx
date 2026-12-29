/**
 * Dashboard de Tesorería: saldo consolidado, cartera 30 días, curva de flujo
 * proyectado y top de cartera vencida (CxC/CxP).
 */
import { KpiGridSkeleton } from "@/components/shared/skeletons";
import { AsyncBoundary } from "@/components/shared/states/AsyncBoundary";
import { Link } from "react-router";
import { Wallet, ArrowRight, FileText, TrendingUp, AlertTriangle } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { useDocumentTitle } from "@/hooks/shared";
import { useMovimientosPendientes, useResumenTesoreria } from "@/features/tesoreria/hooks";
import { usePdfExport } from "@/hooks/shared/usePdfExport";
import { descargarPdf } from "@/pdf/render/descargarPdf";
// P12: ReporteTesoreriaDocument se carga dinámicamente en el handler.
import { PageContainer } from "@/components/shared/PageContainer";
import { withOrgPrefix } from "@/features/configuracion/services/orgFilename";
import { ROUTES } from "@/constants/routes";
import { todayLocalISO } from "@/lib/date/today";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { formatFechaEs } from "@/lib/formatters/dates";
import { TesoreriaKpis } from "./_sections/TesoreriaKpis";
import { TesoreriaFlujoMonedas } from "./_sections/TesoreriaFlujoMonedas";
import { TesoreriaFlujoChart } from "./_sections/TesoreriaFlujoChart";
import { TesoreriaTopCartera } from "./_sections/TesoreriaTopCartera";
import { TesoreriaTcAvisos } from "./_sections/TesoreriaTcAvisos";
import { TipoCambioFallbackBanner } from "@/features/catalogos";
import { useExchangeRates } from "@/features/catalogos/hooks";

const pendientesVisibles = (valor?: number | null) => valor != null && valor > 0 ? valor : null;

export default function Tesoreria() {
  useDocumentTitle("Tesorería");
  const { data, isLoading, isError, refetch } = useResumenTesoreria();
  const pendientesQ = useMovimientosPendientes();
  const pendientes = pendientesVisibles(pendientesQ.data);
  const hoy = todayLocalISO();
  // EC-10: `esFallback` es la única señal que distingue TC oficial de respaldo.
  const { data: rates } = useExchangeRates();
  const tcEstimado = rates?.esFallback === true;
  const pdf = usePdfExport({ method: "TESORERIA_REPORTE_PDF" });

  const handlePdf = () => {
    if (!data) return;
    void pdf.run(async () => {
      const { ReporteTesoreriaDocument } = await import("@/pdf/documents/ReporteTesoreriaDocument");
      await descargarPdf(
        <ReporteTesoreriaDocument fechaCorte={hoy} resumen={data} />,
        await withOrgPrefix(`Reporte_Tesoreria_${hoy}.pdf`),
      );
    });
  };

  return (
    <PageContainer finance>
      <PageHeader
        title="Tesorería"
        description={`Saldo bancario, cartera y flujo esperado · saldos al ${formatFechaEs(hoy, { day: "2-digit", month: "2-digit", year: "numeric" })}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" onClick={handlePdf} disabled={!data || pdf.isExporting} loading={pdf.isExporting}>
              <FileText className="mr-2 size-4" /> {pdf.isExporting ? "Generando…" : "Reporte PDF"}
            </Button>
            <Button variant="outline" asChild>
              <Link to={ROUTES.TESORERIA_CUENTAS}><Wallet className="mr-2 size-4" /> Cuentas</Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to={ROUTES.TESORERIA_FLUJO}><TrendingUp className="mr-2 size-4" /> Flujo 90 días</Link>
            </Button>
            <Button asChild>
              <Link to={ROUTES.TESORERIA_CONCILIACION}>
                Conciliación
                {pendientes ? (
                  <Badge variant="warning" className="ml-2">{pendientes}</Badge>
                ) : null}
                <ArrowRight className="ml-2 size-4" />
              </Link>
            </Button>
          </div>
        }
      />

      {/* P1-1: `|| !data` congelaba el esqueleto cuando la consulta fallaba. */}
      <AsyncBoundary
        isLoading={isLoading}
        isError={isError || (!isLoading && !data)}
        onRetry={() => void refetch()}
        skeleton={<KpiGridSkeleton count={4} heightClass="h-20" />}
        errorTitle="No se pudo cargar el resumen de tesorería"
      >
        {data ? (
          <>
            {/* EC-10: el respaldo operativo (17.25) NO es TC oficial; el badge
                no debe decir "TC DOF" ni verse informativo cuando lo estamos usando. */}
            <TipoCambioFallbackBanner />
            <TesoreriaTcAvisos
              tipoCambioUsd={data.tipo_cambio_usd ?? null}
              tipoCambioFecha={data.tipo_cambio_fecha ?? null}
              tcEstimado={tcEstimado}
              saldoIncompleto={data.saldo_bancos_incompleto === true}
              saldosPorMoneda={data.saldos_por_moneda}
              monedasExcluidas={data.saldos_monedas_excluidas ?? []}
            />


            {pendientesQ.isError && <p role="alert">Movimientos pendientes por verificar.</p>}
            {pendientes && (
              <Alert variant="warning">
                <AlertTriangle className="size-4" aria-hidden />
                <AlertDescription className="flex flex-wrap items-center gap-2">
                  <span>
                    Hay <strong>{pendientes}</strong> movimiento{pendientes === 1 ? "" : "s"} bancario
                    {pendientes === 1 ? "" : "s"} sin conciliar.
                  </span>
                  <Link to={ROUTES.TESORERIA_CONCILIACION} className="text-accent hover:underline">
                    Ir a conciliación
                  </Link>
                </AlertDescription>
              </Alert>
            )}

            <TesoreriaKpis data={data} />

            {data.cuentas.length === 0 ? (
              <Alert variant="info">
                <AlertDescription>
                  Aún no hay cuentas bancarias.{" "}
                  <Link to={ROUTES.TESORERIA_CUENTAS} className="text-accent underline">
                    Da de alta una
                  </Link>{" "}
                  para ver el saldo real.
                </AlertDescription>
              </Alert>
            ) : null}

            <div className="lc-workspace grid gap-6 2xl:grid-cols-[minmax(0,1fr)_34rem]">
              <TesoreriaFlujoChart />
              <TesoreriaFlujoMonedas flujo={data.flujo} />
            </div>

            <div className="lc-workspace grid gap-6 md:grid-cols-2">
              <TesoreriaTopCartera
                titulo="Top 5 deudores por moneda (vencidos)"
                items={data.top_deudores}
                vacio="Sin clientes con facturas vencidas."
                tono="cobrar"
                totalVencido={data.cartera_vencida_total_mxn}
                countVencido={data.cartera_vencida_count}
                excluidoPorMoneda={data.cartera_vencida_excluido_por_moneda}
                verTodoLabel="Ver cobranza"
                verTodoTo={ROUTES.CARTERA}
              />
              <TesoreriaTopCartera
                titulo="Top 5 proveedores por pagar por moneda"
                items={data.top_acreedores}
                vacio="Sin proveedores con facturas vencidas."
                tono="pagar"
                totalVencido={data.cxp_vencidas_total_mxn}
                countVencido={data.cxp_vencidas_count}
                excluidoPorMoneda={data.cxp_vencidas_excluido_por_moneda}
                verTodoLabel="Ver antigüedad CxP"
                verTodoTo={ROUTES.COMPRAS_AGING}
              />
            </div>
          </>
        ) : null}
      </AsyncBoundary>
    </PageContainer>
  );
}
