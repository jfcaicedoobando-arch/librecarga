/**
 * Página: matriz de tarifas (alta + lista filtrable) con la bandeja de pricing
 * y Cotizado vs real como pestañas (`?tab=bandeja` / `?tab=costo-real`).
 */
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Plus, Plane, Upload } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { CosteoTarifasFiltros } from "@/features/costeo/components/CosteoTarifasFiltros";
import { TarifasKpis } from "@/features/costeo/components/TarifasKpis";
import { TarifasFilterChips } from "@/features/costeo/components/TarifasFilterChips";
import { useDocumentTitle, usePermissions } from "@/hooks/shared";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { BandejaPricingPanel, CostoVsRealPanel } from "@/features/crm";
import {
  useCosteoTarifasPageState,
  DEFAULT_ESTADO,
} from "./useCosteoTarifasPageState";
import { CosteoTarifasResultados } from "./_sections/CosteoTarifasResultados";
import { CosteoTarifasDialogs } from "./_sections/CosteoTarifasDialogs";
import { useFiltrosCatalogoCosteo } from "./_sections/useFiltrosCatalogoCosteo";

export default function CosteoTarifas() {
  const [params, setParams] = useSearchParams();
  const tabUrl = params.get("tab");
  const tab = tabUrl === "bandeja" || tabUrl === "costo-real" ? tabUrl : "tarifas";
  useDocumentTitle(tab === "bandeja" ? "Bandeja de pricing" : "Tarifas de costeo");
  const cambiarTab = (v: string) => {
    const n = new URLSearchParams(params);
    n.set("tab", v);
    setParams(n, { replace: true });
  };
  const { role } = usePermissions();
  const puedeAltaTarifas = role !== "vendedor";
  const s = useCosteoTarifasPageState();
  const [multimodo, setMultimodo] = useState(false);
  const [importarMm, setImportarMm] = useState(false);
  const {
    agentes, tipos, rutaLabel, catalogosConError, retryingCatalogos, reintentarCatalogos,
  } = useFiltrosCatalogoCosteo(s.rutaIdFromUrl, s.tarifas[0]);

  return (
    <PageContainer className="short:space-y-3">
      <Tabs value={tab} onValueChange={cambiarTab} className="min-w-0">
        <ScrollableTabsList activeValue={tab} aria-label="Tarifas de costeo">
          <TabsTrigger value="tarifas" className="gap-1.5">
            Tarifas
            {!s.isLoading && (
              <Badge variant="neutral" size="sm">{s.tarifasFiltradas.length}</Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="bandeja">Bandeja de pricing</TabsTrigger>
          <TabsTrigger value="costo-real">Cotizado vs real</TabsTrigger>
        </ScrollableTabsList>
        <TabsContent value="tarifas">
          <div className="space-y-4 pt-4" aria-busy={s.isFetching || undefined}>
            <PageHeader
              title="Tarifas de costeo"
              description="Consulta tarifas marítimas, aéreas y terrestres por agente y ruta."
              actions={
                puedeAltaTarifas ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" size="sm" onClick={() => setImportarMm(true)}>
                      <Upload className="size-4 mr-1.5" aria-hidden />
                      Importar aéreas/terrestres
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => setMultimodo(true)}>
                      <Plane className="size-4 mr-1.5" aria-hidden />
                      Nueva aérea/terrestre
                    </Button>
                    <Hint label="Puedes capturar una tarifa o seleccionar varias rutas para crearlas en lote.">
                      <Button size="sm" onClick={s.nuevo}>
                        <Plus className="size-4 mr-1.5" aria-hidden />
                        Nueva tarifa marítima
                      </Button>
                    </Hint>
                  </div>
                ) : undefined
              }
            />

            <TarifasKpis
              tarifas={s.tarifas}
              onFilterPendientes={s.onFilterPendientes}
              onFilterPorVencer={s.onFilterPorVencer}
              activeKpi={s.activeKpi}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-body-sm text-muted-foreground">
              <p>
                El resumen usa los filtros de vigencia, agente, contenedor y ruta. La lista también aplica búsqueda, aprobación y Por vencer.
              </p>
              {s.isFetching && !s.isLoading && (
                <Badge variant="neutral" size="sm">Actualizando…</Badge>
              )}
            </div>

            {s.rutaIdFromUrl && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted/40 px-3 py-2">
                <p className="text-body">
                  Filtrando por ruta: <span className="font-medium">{rutaLabel}</span>
                </p>
                <Button variant="ghost" size="sm" onClick={s.clearRutaUrl}>
                  Limpiar filtro
                </Button>
              </div>
            )}

            {catalogosConError && (
              <ErrorStateInline
                title="No se pudieron cargar todos los catálogos de filtro"
                message="Algunos selectores de agente, contenedor o ruta pueden estar incompletos."
                onRetry={reintentarCatalogos}
                retrying={retryingCatalogos}
              />
            )}

            <CosteoTarifasFiltros
              estado={s.estado}
              onEstadoChange={s.setEstado}
              aprobacion={s.aprobacion}
              onAprobacionChange={s.setAprobacion}
              agenteId={s.agenteId}
              onAgenteChange={s.setAgenteId}
              tipoId={s.tipoId}
              onTipoChange={s.setTipoId}
              busqueda={s.busqueda}
              onBusquedaChange={s.setBusqueda}
              agentes={agentes}
              tipos={tipos}
              counts={{ pendientes: s.pendientesCount, programadas: s.programadasCount }}
              onClearAll={s.clearAll}
              hasActiveFilters={s.hasActiveFilters}
              total={s.tarifasFiltradas.length}
              viewMode={s.viewMode}
              onViewModeChange={s.changeView}
            />

            <TarifasFilterChips
              estado={s.estado}
              aprobacion={s.aprobacion}
              agenteId={s.agenteId}
              tipoId={s.tipoId}
              busqueda={s.busqueda}
              soloPorVencer={s.soloPorVencer}
              onClearPorVencer={() => s.setSoloPorVencer(false)}
              agentes={agentes}
              tipos={tipos}
              onClearEstado={() => s.setEstado(DEFAULT_ESTADO)}
              onClearAprobacion={() => s.setAprobacion("todas")}
              onClearAgente={() => s.setAgenteId("todos")}
              onClearTipo={() => s.setTipoId("todos")}
              onClearBusqueda={() => s.setBusqueda("")}
              onClearAll={s.clearAll}
            />

            <CosteoTarifasResultados estado={s} rutaLabel={rutaLabel} />
          </div>
        </TabsContent>
        <TabsContent value="bandeja">
          <div className="space-y-4 pt-4">
            <BandejaPricingPanel />
          </div>
        </TabsContent>
        <TabsContent value="costo-real">
          <div className="pt-4"><CostoVsRealPanel /></div>
        </TabsContent>
      </Tabs>
      <CosteoTarifasDialogs
        estado={s}
        multimodo={multimodo}
        onMultimodoChange={setMultimodo}
        importarMm={importarMm}
        onImportarMmChange={setImportarMm}
      />
    </PageContainer>
  );
}
