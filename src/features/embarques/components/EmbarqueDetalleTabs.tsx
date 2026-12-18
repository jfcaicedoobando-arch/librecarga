import { lazy, Suspense, useMemo, useState, type ReactNode } from "react";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { EmbarqueDetalleTabsBar } from "@/features/embarques/components/_sections/EmbarqueDetalleTabsBar";
import { Separator } from "@/components/ui/separator";
import { AlertaBorrador } from "@/features/embarques/components/_sections/AlertaBorrador";

import { useEmbarqueDetalleTabsData } from "@/features/embarques/hooks/useEmbarqueDetalleTabsData";
import { useContenedoresEmbarque } from "@/features/embarques/hooks/useContenedoresEmbarque";
import { monedasExtranjerasActivas, tieneContenedorOperativo } from "@/features/embarques/domain/pnlPresentacion";
import type { EmbarqueDetalleTabsProps, PnlView } from "./_sections/embarqueDetalleTabsTypes";
import { PnlViewSelector } from "./_sections/PnlViewSelector";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { EDITAR_DOCUMENTOS_EMBARQUE } from "@/lib/access/permissionMatrix.operaciones";
import { hasRole } from "@/lib/access/permissionMatrix";
import { TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE } from "@/lib/access/permissionMatrix.finanzas";
import { useGarantiasContenedor } from "@/features/embarques/hooks/useGarantiasContenedor";
import { useDocsFaltantesParaEstado } from "@/features/embarques/hooks/useDocsFaltantesParaEstado";
import { getSiguienteEstado } from "@/features/embarques/hooks/useEmbarqueEstadoActions.helpers";
import { useValidacionCierre } from "@/features/embarques/hooks/useCierreEmbarque";
import { sincronizarCheckDocumentosCierre } from "@/features/embarques/utils/cierreDocsSync";
import { labelExpediente } from "@/lib/domain/labelExpediente";
import { useAlmacenajeOperacion } from "@/features/almacenaje/hooks/useAlmacenajeOperacion";

const TabResumen = lazy(() => import("./TabResumen").then((m) => ({ default: m.TabResumen })));
const TabAlmacenaje = lazy(() => import("@/features/almacenaje/components/TabAlmacenajeEmbarque").then((m) => ({ default: m.TabAlmacenajeEmbarque })));
const TabDocumentos = lazy(() => import("./_sections/DocumentosDetalleContenido"));
const TabFacturasEntrantes = lazy(() => import("./TabFacturasEntrantes").then((m) => ({ default: m.TabFacturasEntrantes })));
const TabCostos = lazy(() => import("./TabCostos").then((m) => ({ default: m.TabCostos })));
const TabFacturacionEmbarque = lazy(() => import("./TabFacturacionEmbarque").then((m) => ({ default: m.TabFacturacionEmbarque })));
const TabNotas = lazy(() => import("./TabNotas").then((m) => ({ default: m.TabNotas })));
const TabTracking = lazy(() => import("./TabTracking").then((m) => ({ default: m.TabTracking })));
const TabConciliacion = lazy(() => import("./TabConciliacion").then((m) => ({ default: m.TabConciliacion })));
const TabPnl = lazy(() => import("./TabPnl").then((m) => ({ default: m.TabPnl })));
const TabPnlContenedor = lazy(() => import("./TabPnlContenedor").then((m) => ({ default: m.TabPnlContenedor })));
const TabSeguros = lazy(() => import("./TabSeguros").then((m) => ({ default: m.TabSeguros })));
const TabCierre = lazy(() => import("./TabCierre").then((m) => ({ default: m.TabCierre })));
const GarantiasDemorasContenido = lazy(() => import("./_sections/GarantiasDemorasContenido").then((m) => ({ default: m.GarantiasDemorasContenido })));

function CargaDetalleTab({ query, children }: {
  query: ReturnType<typeof useEmbarqueDetalleTabsData>["query"];
  children: ReactNode;
}) {
  return (
    <CargaGuard
      isLoading={query?.isLoading}
      isError={query?.isError}
      onRetry={query ? () => void query.refetch() : undefined}
      errorTitle="No pudimos cargar esta pestaña"
    >
      {query?.isLoading ? <ListSkeleton /> : (
        <Suspense fallback={<ListSkeleton />}>{children}</Suspense>
      )}
    </CargaGuard>
  );
}

function useOpcionesContenedor(embarqueId: string, esMaritimo: boolean, activeTab: string) {
  const necesitaContenedores = !esMaritimo || activeTab === "pnl";
  const { data: contenedores = [] } = useContenedoresEmbarque(necesitaContenedores ? embarqueId : undefined);
  const { data: garantias = [] } = useGarantiasContenedor(esMaritimo ? undefined : embarqueId);
  return {
    mostrarGarantias: esMaritimo || contenedores.length > 0 || garantias.length > 0,
    permitePnlContenedor: tieneContenedorOperativo(contenedores),
  };
}

export function EmbarqueDetalleTabs({
  embarque, embarqueId, activeTab, setActiveTab, estadoVisual, canEdit, borradorNota, trackingGuard,
}: EmbarqueDetalleTabsProps) {
  const [pnlView, setPnlView] = useState<PnlView>("global");
  const { canEditCostosEmbarque, role } = usePermissions();
  const mostrarTabsFinancieras = role !== "coordinador_logistico";
  const almacenaje = useAlmacenajeOperacion(embarqueId);
  const sinAlmacenaje = activeTab === "almacenaje" && almacenaje.data === null;
  const tabEfectivo = sinAlmacenaje || (!mostrarTabsFinancieras && TABS_FINANCIERAS_RESTRINGIDAS_EMBARQUE.has(activeTab))
    ? "resumen" : activeTab;
  const canEditDocumentos = canEdit && hasRole(EDITAR_DOCUMENTOS_EMBARQUE, role ?? null);
  const esMaritimo = embarque.modo === "Marítimo";
  const { conceptosVenta, conceptosCosto, documentos, facturas, financials, query } =
    useEmbarqueDetalleTabsData(embarque, activeTab);
  const { mostrarGarantias, permitePnlContenedor } = useOpcionesContenedor(embarqueId, esMaritimo, activeTab);
  const siguienteEstado = getSiguienteEstado(estadoVisual);
  const { faltantes: docsFaltantes } = useDocsFaltantesParaEstado(embarqueId, siguienteEstado);
  const { data: cierreCheck } = useValidacionCierre(embarqueId);
  const pendientes = useMemo(() => ({
    documentos: docsFaltantes.length,
    cierre: cierreCheck?.cerrado ? 0 : sincronizarCheckDocumentosCierre(cierreCheck?.checks ?? [], docsFaltantes).filter((c) => !c.ok).length,
  }), [docsFaltantes, cierreCheck]);
  const folio = labelExpediente(embarque.expediente, embarque.id, embarque.estado);
  const monedasExtranjeras = useMemo(
    () => monedasExtranjerasActivas(conceptosVenta, conceptosCosto),
    [conceptosVenta, conceptosCosto],
  );
  return (
    <Tabs value={tabEfectivo} onValueChange={setActiveTab}>
      <EmbarqueDetalleTabsBar
        mostrarGarantias={mostrarGarantias}
        mostrarAlmacenaje={Boolean(almacenaje.data)}
        mostrarTabsFinancieras={mostrarTabsFinancieras}
        soloHistorico={!esMaritimo}
        folio={folio}
        estadoVisual={estadoVisual}
        pendientes={pendientes}
      />

      {estadoVisual === "Borrador" && <AlertaBorrador etd={embarque.etd ?? null} />}

      <CargaDetalleTab query={query}>
        <TabsContent value="resumen" className="space-y-6">
          <TabResumen embarque={embarque} />
        </TabsContent>

        <TabsContent value="tracking">
          <TabTracking embarqueId={embarqueId} embarque={embarque} {...trackingGuard} />
        </TabsContent>

        <TabsContent value="almacenaje">
          <TabAlmacenaje embarqueId={embarqueId} />
        </TabsContent>

        <TabsContent value="documentos">
          <TabDocumentos embarque={embarque} documentos={documentos} docsFaltantes={docsFaltantes} siguienteEstado={siguienteEstado} canEdit={canEditDocumentos} />
        </TabsContent>
        <TabsContent value="costos" className="space-y-6">
          <TabCostos
            conceptosCosto={conceptosCosto}
            totalVenta={financials.totalVenta}
            totalCosto={financials.totalCosto}
            utilidad={financials.utilidad}
            margen={financials.margen}
            montosSinTipoCambio={financials.montosSinTipoCambio}
            tipoCambioUsd={embarque.tipo_cambio_usd}
            tipoCambioEur={embarque.tipo_cambio_eur}
            monedasExtranjeras={monedasExtranjeras}
            embarqueId={embarqueId}
            canEditCostos={canEditCostosEmbarque}
          />
          <Separator />
          <TabFacturasEntrantes embarqueId={embarqueId} canEdit={canEdit}
            cerrado={embarque.estado === "Cerrado"} />
        </TabsContent>

        {/* Garantías y Demoras fusionadas (v13.66.15): mismo dominio (free time / depósito por contenedor). */}
        <TabsContent value="garantias" className="space-y-6">
          <GarantiasDemorasContenido embarqueId={embarqueId} esMaritimo={esMaritimo}
            mostrar={mostrarGarantias} canEdit={canEdit} fechaLlegada={embarque.fecha_llegada_real ?? null} />
        </TabsContent>

        <TabsContent value="seguros">
          <TabSeguros embarqueId={embarqueId} canEdit={canEdit}
            tipoCambioUsd={embarque.tipo_cambio_usd} tipoCambioEur={embarque.tipo_cambio_eur} />
        </TabsContent>

        <TabsContent value="facturacion">
          <TabFacturacionEmbarque facturas={facturas} canEdit={canEdit} embarque={embarque} />
        </TabsContent>

        {mostrarTabsFinancieras && (
          <>
            <TabsContent value="conciliacion" className="space-y-6">
              <TabConciliacion embarqueId={embarqueId} />
            </TabsContent>

            {/* P&L unificada (v13.66.15): toggle Global / Por contenedor. */}
            <TabsContent value="pnl" className="space-y-4">
              <PnlViewSelector
                visible={permitePnlContenedor}
                value={pnlView}
                onChange={setPnlView}
              />
              {pnlView === "global" || !permitePnlContenedor
                ? <TabPnl embarqueId={embarqueId} estadoEmbarque={embarque.estado} monedasExtranjeras={monedasExtranjeras} />
                : <TabPnlContenedor embarqueId={embarqueId} expediente={embarque.expediente ?? ""} conceptosVenta={conceptosVenta} conceptosCosto={conceptosCosto} />}
            </TabsContent>
          </>
        )}

        <TabsContent value="cierre" className="space-y-6">
          <TabCierre
            embarqueId={embarqueId}
            estatus={embarque.estado ?? ""}
            modo={embarque.modo}
            expediente={embarque.expediente || ""}
            docsRequeridos={documentos.filter((d) => d.estado !== "No aplica").length}
            docsFaltantes={docsFaltantes}
            mostrarTabsFinancieras={mostrarTabsFinancieras}
          />
        </TabsContent>

        <TabsContent value="notas">
          <TabNotas embarqueId={embarqueId} {...borradorNota} />
        </TabsContent>
      </CargaDetalleTab>
    </Tabs>
  );
}
