import { useDeferredValue } from "react";
import { ClipboardList, Plus } from "lucide-react";
import { useDocumentTitle } from "@/hooks/shared";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { hasRouteAccess } from "@/lib/access/roleRouteMatrix";
import { Card, CardContent } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { CargaGuard } from "@/components/shared/states/CargaGuard";

import EmbarquesFiltros from "@/features/embarques/components/EmbarquesFiltros";
import { FiltroDemorasEmbarques } from "../components/demoras/FiltroDemorasEmbarques";
import { EmbarquesAlertasPanel } from "@/features/embarques/components/EmbarquesAlertasPanel";
import { EmbarquesAlertasError } from "@/features/embarques/components/EmbarquesAlertasError";
import { EmbarquesEmptyState } from "@/features/embarques/components/EmbarquesEmptyState";
import { EmbarquesSortIndicator } from "@/features/embarques/components/EmbarquesSortIndicator";
import { EmbarquesHeaderActions } from "@/features/embarques/components/EmbarquesHeaderActions";
import { useEmbarquesPageController } from "@/features/embarques/hooks";
import { EmbarqueMobileCard } from "@/features/embarques/components/EmbarqueMobileCard";
import { EmbarquesTablaVacia } from "@/features/embarques/components/EmbarquesTablaVacia";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { FloatingActionButton } from "@/components/shared/FloatingActionButton";
import { EtiquetaMargenBajo } from '../components/EtiquetaMargenBajo';
import { Button } from '@/components/ui/button';

import { buildEmbarquesDescription } from "@/features/embarques/domain/embarquesPageHelpers";

export default function Embarques() {
  useDocumentTitle("Embarques");
  const {
    state, clientes, operadoresUnicos, columns, isLoading, isError, refetch, isEmptyState,
    exportarCsv, exportandoCsv,
    navigate, prefetchEmbarque,
    etiquetasMargen, etiquetasMargenError, refetchEtiquetasMargen,
  } = useEmbarquesPageController();
  // v13.303.26 — el CTA "Nuevo embarque" desaparece: los embarques sólo se crean
  // desde una cotización Aceptada (política tarifa-first, sin excepciones).
  const canCrear = false;
  const { role } = usePermissions();
  const puedeVerCotizaciones = hasRouteAccess(role, "/cotizaciones");

  const {
    search, filterModo, filterEstado, filterCliente, filterOperador, filterAlerta,
    fechaDesde, fechaHasta, page, pageSize,
    sortKey, sortDir, handleSortChange,
    setSearch, applyFilters, setFilterModo, setFilterEstado, setFilterCliente, setFilterOperador, setFilterAlerta,
    setFechaDesde, setFechaHasta, setPage, setPageSize, limpiarFiltros,
    filtered, expedientesCount, totalPages, totalCount, alertasResumen,
    alertasError, refetchAlertas,
  } = state;


  const goNuevo = () => navigate("/embarques/nuevo");
  // UIA-16: el alta directa está bloqueada por la política tarifa-first. En vez
  // de esconder la puerta de entrada, explicamos el prerrequisito y llevamos a
  // Cotizaciones (navegación proactiva, no un error después del hecho).
  const goNuevoDesdeCotizacion = () => {
    navigate("/cotizaciones?aceptadasSinEmbarque=si", { state: { origen: "nuevo-embarque" } });
  };
  // E-12 (auditoría visual 2026-08-24): mientras la consulta no resuelve, el
  // encabezado no puede afirmar "0 embarques" — se contradecía con el skeleton
  // de la tabla y parecía una carga colgada.
  const headerDescription = isLoading
    ? "Cargando embarques…"
    : buildEmbarquesDescription(expedientesCount, filterEstado !== "todos");



  // Diferimos las filas visibles del listado para que al cambiar filtros/página
  // el re-render pesado de la tabla no bloquee inputs ni interacciones (React 18).
  const deferredFiltered = useDeferredValue(filtered);
  const isHydratingRows = deferredFiltered.length === 0 && filtered.length > 0;

  return (
    // pb-24 md:pb-0: evita que el FAB tape la última fila en mobile.
    <PageContainer width="wide" className="pb-24 md:pb-0">


      <PageHeader
        title="Embarques"
        description={headerDescription}
        actions={
          isEmptyState ? null : (
            <EmbarquesHeaderActions
              canEdit={canCrear}
              exportandoCsv={exportandoCsv}
              onExport={exportarCsv}
              onNuevo={goNuevo}
              onNuevoDesdeCotizacion={puedeVerCotizaciones ? goNuevoDesdeCotizacion : undefined}
            />

          )
        }
      />

      <CargaGuard
        isLoading={isLoading}
        isError={isError}
        onRetry={() => refetch()}
        errorTitle="No pudimos cargar los embarques"
        errorDescription="Revisa tu conexión e intenta de nuevo."
      >
        {isEmptyState ? (
          <EmbarquesEmptyState canEdit={canCrear} onCreate={goNuevo} onBuscarCotizacion={goNuevoDesdeCotizacion} />
        ) : (
          <>
          {alertasError ? (
            <EmbarquesAlertasError onRetry={() => void refetchAlertas()} />
          ) : alertasResumen ? (
            <EmbarquesAlertasPanel
              resumen={alertasResumen}
              activeAlerta={filterAlerta}
              onSelect={(a) => { setFilterAlerta(a); setPage(0); }}
            />
          ) : null}
          <Card>
            <CardContent className="p-4">
              <EmbarquesFiltros
                search={search}
                onSearchChange={setSearch}
                onClearAll={limpiarFiltros}
                onApplyFilters={applyFilters}
                filterModo={filterModo}
                onFilterModoChange={setFilterModo}
                filterEstado={filterEstado}
                onFilterEstadoChange={setFilterEstado}
                filterCliente={filterCliente}
                onFilterClienteChange={setFilterCliente}
                filterOperador={filterOperador}
                onFilterOperadorChange={setFilterOperador}

                fechaDesde={fechaDesde}
                onFechaDesdeChange={setFechaDesde}
                fechaHasta={fechaHasta}
                onFechaHastaChange={setFechaHasta}
                clientes={clientes}
                operadores={operadoresUnicos}
              />
              <FiltroDemorasEmbarques value={filterAlerta} onChange={(a) => { setFilterAlerta(a); setPage(0); }} />
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-0">
              {etiquetasMargenError && <div className="flex flex-wrap items-center gap-2 p-3 text-body-sm text-warning">
                No se pudieron consultar las etiquetas de margen.
                <Button variant="outline" size="sm" onClick={() => void refetchEtiquetasMargen()}>Reintentar</Button>
              </div>}
              <EmbarquesSortIndicator
                sortKey={sortKey}
                sortDir={sortDir}
                onClear={() => handleSortChange(null, "desc")}
                onSortChange={handleSortChange}
              />
              <ResponsiveDataTable
                columns={columns}
                data={deferredFiltered}
                isLoading={isLoading || isHydratingRows}
                emptyState={<EmbarquesTablaVacia onLimpiar={limpiarFiltros} />}
                getRowHref={(e) => `/embarques/${e.id}`}
                onRowMouseEnter={(e) => prefetchEmbarque(e.id)}
                rowKey={(e) => e.id}
                rowClassName={() => "group"}
                sortMode="server"
                controlledSort={{ key: sortKey, dir: sortDir }}
                onSortChange={handleSortChange}
                density={TABLE_DENSITY.listado}
                className="pb-24 sm:pb-0"
                mobileCard={(e) => <div><EmbarqueMobileCard embarque={e} /><EtiquetaMargenBajo data={etiquetasMargen?.[e.id]} /></div>}
                pagination={{
                  page,
                  totalPages,
                  onPageChange: setPage,
                  pageSize,
                  onPageSizeChange: (s: number) => { setPageSize(s); setPage(0); },
                  pageSizeOptions: [50, 100, 200, 500],
                  pageSizeLabels: { 500: "500" },
                  total: totalCount,
                  hideWhenSinglePage: true,
                }}
              />
            </CardContent>
          </Card>
          </>
        )}
      </CargaGuard>

      {/* UIA-16: en mobile el alta primaria vive en el FAB (el header oculta el botón <md). */}
      {!isEmptyState && (canCrear || puedeVerCotizaciones) ? (
        <FloatingActionButton
          onClick={canCrear ? goNuevo : goNuevoDesdeCotizacion}
          icon={canCrear ? <Plus className="h-6 w-6" /> : <ClipboardList className="h-6 w-6" />}
          label={canCrear ? "Nuevo embarque" : "Buscar cotización aceptada"}
        />
      ) : null}
    </PageContainer>
  );
}
