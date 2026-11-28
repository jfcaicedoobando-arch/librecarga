/**
 * Página: matriz de tarifas marítimas (alta + lista filtrable) con la
 * bandeja de pricing como pestaña (`?tab=bandeja`).
 * v13.135.49: vista agrupada por ruta + toggle agrupada/tabla.
 * Oleada 4: migrado a PageContainer + PageHeader compartidos.
 */
import { useSearchParams } from "react-router";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { ScrollableTabsList } from "@/components/shared/ScrollableTabsList";
import { Plus, Plane, Upload } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { invalidateTarifasGraph } from "@/features/costeo/hooks/invalidateTarifasGraph";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { useState } from "react";
import { NuevaTarifaMultimodoDialog } from "@/features/costeo/tarifario/multimodo/NuevaTarifaMultimodoDialog";
import { ImportarMultimodoDialog } from "@/features/costeo/tarifario/multimodo/ImportarMultimodoDialog";
import { useCosteoAgentes } from "@/features/costeo/hooks/useCosteoAgentes";
import { useCosteoRutas } from "@/features/costeo/hooks/useCosteoRutas";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import { TarifaForm } from "@/features/costeo/components/TarifaForm";
import { ConfirmDeleteAlert } from "@/features/costeo/components/ConfirmDeleteAlert";
import { CosteoTarifasFiltros } from "@/features/costeo/components/CosteoTarifasFiltros";
import { TarifasKpis } from "@/features/costeo/components/TarifasKpis";
import { TarifasFilterChips } from "@/features/costeo/components/TarifasFilterChips";
import { useDocumentTitle } from "@/hooks/shared";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { BandejaPricingPanel, CostoVsRealPanel } from "@/features/crm";
import {
  useCosteoTarifasPageState,
  DEFAULT_ESTADO,
} from "./useCosteoTarifasPageState";
import { CosteoTarifasResultados } from "./_sections/CosteoTarifasResultados";
import {
  destinoDe, etiquetaRutaCompleta, origenDe,
} from "@/features/costeo/utils/puertoLabel";

function useFiltrosCatalogoCosteo(
  rutaIdFromUrl: string | null | undefined,
  primeraTarifa: ReturnType<typeof useCosteoTarifasPageState>["tarifas"][number] | undefined,
) {
  const agentesQ = useCosteoAgentes();
  const tiposQ = useTiposContenedor();
  const rutasQ = useCosteoRutas();
  const agentes = agentesQ.data ?? [];
  const tipos = tiposQ.data ?? [];
  const rutas = rutasQ.data ?? [];
  const rutaUrl = rutas.find((r) => r.id === rutaIdFromUrl);
  const rutaLabel = primeraTarifa
    ? etiquetaRutaCompleta(origenDe(primeraTarifa), destinoDe(primeraTarifa))
    : rutaUrl ? `${rutaUrl.puerto_origen_nombre ?? "—"} → ${rutaUrl.puerto_destino_nombre ?? "—"}` : "ruta seleccionada";
  const catalogosConError = agentesQ.isError || tiposQ.isError || rutasQ.isError;
  const retryingCatalogos = agentesQ.isFetching || tiposQ.isFetching || rutasQ.isFetching;
  const reintentarCatalogos = () => {
    if (agentesQ.isError) void agentesQ.refetch();
    if (tiposQ.isError) void tiposQ.refetch();
    if (rutasQ.isError) void rutasQ.refetch();
  };
  return { agentes, tipos, rutaLabel, catalogosConError, retryingCatalogos, reintentarCatalogos };
}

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
  const s = useCosteoTarifasPageState();
  const [multimodo, setMultimodo] = useState(false);
  const [importarMm, setImportarMm] = useState(false);
  const qc = useQueryClient();
  const {
    agentes, tipos, rutaLabel, catalogosConError, retryingCatalogos, reintentarCatalogos,
  } = useFiltrosCatalogoCosteo(s.rutaIdFromUrl, s.tarifas[0]);

  return (
    <PageContainer className="short:space-y-3">
      <Tabs value={tab} onValueChange={cambiarTab} className="min-w-0">
        <ScrollableTabsList activeValue={tab} aria-label="Tarifas de costeo">
          <TabsTrigger value="tarifas">Tarifas</TabsTrigger>
          <TabsTrigger value="bandeja">Bandeja de pricing</TabsTrigger>
          <TabsTrigger value="costo-real">Cotizado vs real</TabsTrigger>
        </ScrollableTabsList>
        <TabsContent value="tarifas">
          <div className="space-y-4 pt-4">
            <PageHeader
              title="Tarifas de costeo"
              description="Consulta tarifas marítimas, aéreas y terrestres por agente y ruta."
              actions={
                <>
                <Button variant="outline" onClick={() => setImportarMm(true)}>
                  <Upload className="size-4 mr-2" />Importar aéreas/terrestres
                </Button>
                <Button variant="outline" onClick={() => setMultimodo(true)}>
                  <Plane className="size-4 mr-2" />Nueva tarifa aérea o terrestre
                </Button>
                <Button
                  onClick={s.nuevo}
                  title="Puedes capturar una tarifa o seleccionar varias rutas para crearlas en lote."
                >
                  <Plus className="size-4 mr-2" />Nueva tarifa marítima
                </Button>
                </>
              }
            />

            <TarifasKpis
              tarifas={s.tarifas}
              onFilterPendientes={s.onFilterPendientes}
              onFilterPorVencer={s.onFilterPorVencer}
              activeKpi={s.activeKpi}
            />
            <p className="text-body-sm text-muted-foreground">
              El resumen usa los filtros de vigencia, agente, contenedor y ruta. La lista también aplica búsqueda, aprobación y Por vencer.
            </p>

            {s.rutaIdFromUrl && (
              <div className="flex items-center justify-between rounded-md border bg-muted/40 px-3 py-2">
                <p className="text-body">
                  Filtrando por ruta:{" "}
                  <span className="font-medium">
                    {rutaLabel}
                  </span>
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

            {/* CosteoTarifasFiltros conservado: interfaz compleja de 5 dimensiones */}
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

            <TarifaForm
              open={s.open}
              onOpenChange={s.setOpen}
              initial={s.initial}
              tarifaId={s.editId}
              tituloOverride={s.editId ? undefined : "Nueva tarifa marítima"}
            />

            <ConfirmDeleteAlert
              open={!!s.aEliminar}
              onOpenChange={(o) => !o && s.setAEliminar(null)}
              title="¿Eliminar esta tarifa?"
              description={s.aEliminar
                ? `${etiquetaRutaCompleta(origenDe(s.aEliminar), destinoDe(s.aEliminar))} · ${s.aEliminar.agente_nombre} · ${s.aEliminar.tipo_contenedor_nombre}. La tarifa se eliminará permanentemente.`
                : "La tarifa se eliminará permanentemente."}
              pending={s.eliminar.isPending}
              onConfirm={() => {
                if (s.aEliminar) {
                  s.eliminar.mutate(s.aEliminar.id, { onSuccess: () => s.setAEliminar(null) });
                }
              }}
            />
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
      <NuevaTarifaMultimodoDialog open={multimodo} onOpenChange={setMultimodo} />
      <ImportarMultimodoDialog open={importarMm} onOpenChange={setImportarMm}
        onDone={() => void invalidateTarifasGraph(qc)} />
    </PageContainer>
  );
}
