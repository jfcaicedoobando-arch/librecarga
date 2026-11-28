/**
 * Tab P&L del detalle de embarque. Orquesta sub-componentes KPI/comparativa/proveedores.
 *
 * v13.56.2 — auditoría (paso 5): descompuesto de 289 → ~115 líneas.
 */
import { KpiGridSkeleton } from "@/components/shared/skeletons";
import { ChartSkeleton } from "@/components/shared/ChartSkeleton";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { fmtPnl, pctPnl } from "@/lib/formatters/pnl";
import { proyectarPnl } from "@/features/embarques/domain/proyectarPnl";
import { PNL_UMBRAL_MARGEN_MIN_PCT } from "@/features/embarques/domain/pnlAlertas";
import { usePnlFinanciero } from "@/features/embarques/hooks/usePnlFinanciero";
import { useFocusSection } from "@/features/embarques/hooks/useFocusSection";
import { KpiCard } from "@/components/shared/KpiCard";
import { PnlDetalleFinanciero } from "./pnl/PnlDetalleFinanciero";
import { PnlProveedoresTable } from "./pnl/PnlProveedoresTable";
import { PnlTipoCambioNota } from "./pnl/PnlTipoCambioNota";
import { PnlAvisosCards } from "./pnl/PnlAvisosCards";

interface Props {
  embarqueId: string;
  /** v13.823.366 — En Borrador sin importes reales no se pintan alertas. */
  estadoEmbarque?: string | null;
  monedasExtranjeras?: string[];
}

// eslint-disable-next-line complexity
export function TabPnl({ embarqueId, estadoEmbarque, monedasExtranjeras = [] }: Props) {
  const { data, isLoading, error, refetch } = usePnlFinanciero(embarqueId);
  const { registerRef } = useFocusSection();

  if (isLoading) {
    return (
      <div className="space-y-4">
        <KpiGridSkeleton count={4} heightClass="h-24" />
        <ChartSkeleton height={256} />
      </div>
    );
  }

  if (error || !data) {
    return (
      <ErrorStateInline
        title="No se pudo cargar el P&L del embarque"
        message={(error as Error | null)?.message ?? "Ocurrió un error inesperado. Intenta de nuevo."}
        onRetry={() => void refetch()}
      />
    );
  }

  const {
    ventaReal, costoReal, ventaPresup, costoPresup, utilidadPresup, margenPresup,
     coberturaNoEvaluada, segurosInconsistentes, documentacionNoEvaluada, conceptosSinDocumentar, costosIncompletos,
     ingresos, ingresosNoEvaluados, ingresosIncompletos, dVenta, dCosto,
     utilidadReal, margenReal, alertaSobrecosto, alertaVenta, alertaMargen, sinActividadReal, dUtilidad
  } = proyectarPnl(data, estadoEmbarque);

  return (
    <div className="space-y-6">
      <div
        ref={registerRef("utilidad")}
        data-focus="utilidad"
        className="grid grid-cols-2 md:grid-cols-4 gap-4"
      >
        {/* v13.823.367 — Sin actividad real (Borrador recién creado) los KPI se
            muestran neutrales: sólo presupuesto como contexto, sin Δ ni tonos
            de alerta; pintar Δ −100% sería una pérdida ficticia. */}
        <KpiCard
          label={ingresosIncompletos ? "Venta observada · provisional" : "Venta real"}
          value={ventaReal === null ? "No calculable" : fmtPnl(ventaReal)}
          delta={
            sinActividadReal || ingresosIncompletos
              ? `Presup. ${fmtPnl(ventaPresup)}`
              : `Presup. ${fmtPnl(ventaPresup)} · Δ ${fmtPnl(dVenta.abs)}`
          }
          variant={sinActividadReal || ingresosIncompletos || ventaReal === null ? "default" : ventaReal >= ventaPresup ? "success" : "warning"}
        />
        <KpiCard
          label={costosIncompletos ? "Costo observado · provisional" : "Costo real"}
          value={costoReal === null ? "No calculable" : fmtPnl(costoReal)}
          delta={
            sinActividadReal || costoReal === null
              ? `Presup. ${fmtPnl(costoPresup)}`
              : `Presup. ${fmtPnl(costoPresup)} · Δ ${fmtPnl(dCosto.abs)}`
          }
          variant={alertaSobrecosto ? "destructive" : "default"}
        />
        <KpiCard
          label="Utilidad real"
          value={utilidadReal === null ? "No calculable" : fmtPnl(utilidadReal)}
          delta={
            sinActividadReal || utilidadReal === null
              ? `Presup. ${fmtPnl(utilidadPresup)}`
              : `Presup. ${fmtPnl(utilidadPresup)} · Δ ${fmtPnl(dUtilidad.abs)}`
          }
          variant={sinActividadReal || utilidadReal === null ? "default" : utilidadReal >= utilidadPresup ? "success" : "destructive"}
        />
        <KpiCard
          label="Margen real"
          // UIA-10: sin venta real el margen no es 0%, es indeterminado.
          value={margenReal === null ? "No calculable" : pctPnl(margenReal)}
          delta={`Presup. ${pctPnl(margenPresup)}`}

          variant={
            sinActividadReal || utilidadReal === null || margenReal === null
              ? "default"
              : utilidadReal < 0 || margenReal < 0
                ? "destructive"
                : margenReal < PNL_UMBRAL_MARGEN_MIN_PCT
                  ? "warning"
                  : "success"
          }
        />
      </div>

      <PnlAvisosCards
        sinActividadReal={sinActividadReal}
        costosIncompletos={costosIncompletos}
        ingresosIncompletos={ingresosIncompletos}
        ingresosNoEvaluados={ingresosNoEvaluados}
        ingresos={ingresos}
        notasCreditoSinBase={data.notas_credito_sin_base}
        costoSinAsignar={data.costo_sin_asignar_mxn}
        facturasSobreasignadas={data.facturas_sobreasignadas}
        coberturaNoEvaluada={coberturaNoEvaluada}
        segurosInconsistentes={segurosInconsistentes}
        documentacionNoEvaluada={documentacionNoEvaluada}
        conceptosSinDocumentar={conceptosSinDocumentar}
        alertaSobrecosto={alertaSobrecosto}
        alertaVenta={alertaVenta}
        alertaMargen={alertaMargen}
        dCostoPct={dCosto.pct}
        margenReal={margenReal}
      />

      <PnlDetalleFinanciero data={data} sinActividadReal={sinActividadReal} />

      <div ref={registerRef("comision")} data-focus="comision">
        <PnlProveedoresTable proveedores={data.por_proveedor} />
      </div>

      <PnlTipoCambioNota
        embarqueId={embarqueId}
        tcUsd={data.tipo_cambio_usd}
        tcEur={data.tipo_cambio_eur}
        monedas={monedasExtranjeras}
      />
    </div>
  );
}
