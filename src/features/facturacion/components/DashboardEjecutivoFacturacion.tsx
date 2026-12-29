import type { BandejaId } from "./bandejas/BandejaTabs";
import { KpiCard } from "@/components/shared/KpiCard";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { formatCurrency, formatCurrencyCompact, formatFechaEs } from "@/lib/formatters";
import { useDashboardEjecutivoFacturacion } from "@/features/facturacion/hooks/useDashboardEjecutivoFacturacion";
import { useCobranzaFilas, useCobranzaKpis } from "@/features/facturacion/hooks/useCobranza";
import { calcularSaldosEur } from "@/features/facturacion/services/cobranzaAggregates";
import type { KpisCobranzaRemotos } from "@/features/facturacion/services";

import { useProformasListasCount } from "@/features/facturacion/hooks/useProformasListas";
import { MiniSerie } from "./DashboardEjecutivoFacturacionMiniSerie";
import { mesLabel } from "./DashboardEjecutivoFacturacionMiniSerie.helpers";

interface FacturadoUi { label: string; tone: "warn" | "default"; hint: string }

/**
 * R8: el KPI decía "Facturado mes" y un MXN 0 se leía como error. Nombramos el
 * mes en curso para que un cero se entienda como "todavía no hay actividad".
 */
function mesEnCurso(): string {
  return formatFechaEs(new Date().toISOString(), { month: "long" });
}

/** UIA-03: sublabel con las porciones en USD y EUR (excluidas del total MXN sin TC). */
function sublabelDivisas(montoUsd: number, montoEur: number): string | undefined {
  const partes: string[] = [];
  if (montoUsd > 0) partes.push(`+ ${formatCurrencyCompact(montoUsd, "USD")}`);
  if (montoEur > 0) partes.push(`+ ${formatCurrencyCompact(montoEur, "EUR")}`);
  return partes.length > 0 ? partes.join(" · ") : undefined;
}

function buildFacturadoUi(facturasSinTc: number, mes: string): FacturadoUi {
  const sinTc = facturasSinTc > 0;
  const base = `Facturado en ${mes} (con IVA)`;
  return {
    label: base,
    tone: sinTc ? "warn" : "default",
    hint: sinTc
      ? `Total facturado CON IVA del mes en curso, convertido a MXN con el tipo de cambio de cada factura (o TC del día como fallback). Excluye canceladas y borradores. No cuadra contra el Estado de resultados, que va sin IVA. Atención: ${facturasSinTc} factura(s) USD con TC inválido (vacío o ≤1) y sin TC del día disponible están excluidas — corrige el TC en cada factura para que cuadre.`
      : "Total facturado CON IVA del mes en curso, convertido a MXN con el tipo de cambio de cada factura (TC inválido como ≤1 se reemplaza con el TC del día). Excluye canceladas y borradores. No cuadra contra el Estado de resultados, que va sin IVA. En la tabla de Emitidas usa el preset 'Este mes' para cuadrar.",
  };
}



/** Suprime el monto cuando la consulta falló: "—" en vez de un falso MXN 0. */
function montoMxn(monto: number, hayError: boolean): string {
  return hayError ? "—" : formatCurrency(monto, "MXN");
}

function buildCobranzaUi(kpis: KpisCobranzaRemotos | undefined, eur: { total_eur: number; vencido_eur: number }) {
  if (!kpis) return { porCobrar: "—", vencido: "—", labelVencido: "Vencido" };
  return {
    porCobrar: formatCurrency(kpis.total_mxn, "MXN"),
    vencido: formatCurrency(kpis.vencido_mxn, "MXN"),
    subDivisasPorCobrar: sublabelDivisas(kpis.total_usd, eur.total_eur),
    subDivisasVencido: sublabelDivisas(kpis.vencido_usd, eur.vencido_eur),
    labelVencido: `Vencido (${kpis.facturas_vencidas})`,
  };
}

/** Mensaje del banner de error según qué consulta falló. */
function mensajeErrorKpis(dashError: boolean, cobError: boolean): string {
  if (dashError && cobError) return "No se pudieron cargar los KPIs de facturación ni los de cobranza.";
  if (dashError) return "No se pudieron cargar los KPIs de facturación del mes.";
  return "No se pudieron cargar los KPIs de cobranza (saldo por cobrar y vencido).";
}

/** Banner de error con reintento para los KPIs del header. */
function BannerErrorKpis({ dashError, cobError, onRetry }: {
  dashError: boolean; cobError: boolean; onRetry: () => void;
}) {
  if (!dashError && !cobError) return null;
  return (
    <ErrorStateInline
      className="py-4"
      message={mensajeErrorKpis(dashError, cobError)}
      onRetry={onRetry}
    />
  );
}

interface ResumenProps { onSelect?: (id: BandejaId) => void }
const indicador = "border-0 bg-transparent shadow-none rounded-none hover:shadow-none hover:bg-muted/40";
function ListasProformasKpi({ onSelect }: ResumenProps) {
  const consultaProformas = useProformasListasCount();
  const proformasListas = consultaProformas.isError ? undefined : consultaProformas.data;
  const listasVariant = (proformasListas ?? 0) > 0 ? "warning" : "default";
  const listasValue = proformasListas == null ? "—" : proformasListas === 1 ? "1 proforma" : `${proformasListas} proformas`;
  return (
    <div className="space-y-2">
      <KpiCard
        label="Listas para facturar" className={indicador}
        onClick={onSelect && (() => onSelect("proformas-listas"))}
        value={listasValue}
        variant={listasVariant}
        valueTooltip="Proformas aceptadas por el cliente y sin factura emitida — listas para timbrar. Se convierten desde la bandeja 'Proformas listas'."
      />
      {consultaProformas.isError && (
        <ErrorStateInline
          className="py-4"
          message="No se pudo consultar el total de proformas listas para facturar."
          onRetry={() => void consultaProformas.refetch()}
          retrying={consultaProformas.isFetching}
        />
      )}
    </div>
  );
}

export function DashboardEjecutivoFacturacion({ onSelect }: ResumenProps) {
  const dash = useDashboardEjecutivoFacturacion();
  const cobranza = useCobranzaKpis();
  const cobranzaFilas = useCobranzaFilas();
  const eur = calcularSaldosEur(cobranzaFilas.data ?? []);

  // Fail-closed: un error de carga NO se pinta como "MXN 0".
  const dashError = dash.isError;
  const cobError = cobranza.isError;

  const dashSinMonto = dashError || !dash.data;
  const facturadoMes = montoMxn(dash.data?.facturado_mes_mxn ?? 0, dashSinMonto);
  const cobradoMes = montoMxn(dash.data?.cobrado_mes_mxn ?? 0, dashSinMonto);
  const { porCobrar, vencido, subDivisasPorCobrar, subDivisasVencido, labelVencido } = buildCobranzaUi(cobError ? undefined : cobranza.data, eur);

  const tendencia = dash.data?.tendencia ?? [];
  const facturadoArr = tendencia.map((t) => t.facturado_mxn);
  const cobradoArr = tendencia.map((t) => t.cobrado_mxn);
  const meses = tendencia.map((t) => mesLabel(t.mes));

  const mes = mesEnCurso();
  const facturado = buildFacturadoUi(dash.data?.facturas_sin_tc ?? 0, mes);
  const facturadoVariant = facturado.tone === "warn" ? "warning" : "default";

  return (
    <div className="space-y-2">
      <BannerErrorKpis
        dashError={dashError}
        cobError={cobError}
        onRetry={() => {
          if (dashError) void dash.refetch();
          if (cobError) void cobranza.refetch();
        }}
      />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-y-2 md:divide-x">
        <ListasProformasKpi onSelect={onSelect} />
        <KpiCard className={indicador} label={facturado.label} value={facturadoMes} variant={facturadoVariant} valueTooltip={facturado.hint} />
        <KpiCard
          label={`Cobrado en ${mes}`}
          className={indicador} value={cobradoMes}
          variant="success"
          valueTooltip="Pagos aplicados a facturas durante el mes en curso, en MXN equivalente. Un cero significa que aún no se registran cobros este mes."
        />
        <KpiCard
          label="Saldo por cobrar" className={indicador}
          onClick={onSelect && (() => onSelect("por-cobrar"))}
          value={porCobrar}
          sublabel={subDivisasPorCobrar}
          valueTooltip="Saldo total pendiente de cobro de todas las facturas vivas (no sólo del mes en curso). Las facturas en USD y EUR se muestran aparte para no mezclar monedas sin tipo de cambio."
        />
        <KpiCard label={labelVencido} className={indicador}
          onClick={onSelect && (() => onSelect("vencidas"))} value={vencido} sublabel={subDivisasVencido} variant="destructive" />
      </div>

      {tendencia.some((t) => t.facturado_mxn !== 0 || t.cobrado_mxn !== 0) && (
        <div className="lc-section">
          <details>
            <summary className="cursor-pointer rounded-sm flex min-h-11 items-center md:min-h-0 text-body-sm font-medium focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
              Tendencia · Últimos 6 meses (MXN)
            </summary>
            <div className="mt-3 flex flex-col items-start gap-6 sm:flex-row">
              <MiniSerie titulo="Facturado" data={facturadoArr} meses={meses} colorClass="bg-primary/70" />
              <MiniSerie titulo="Cobrado" data={cobradoArr} meses={meses} colorClass="bg-success/70" />
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
