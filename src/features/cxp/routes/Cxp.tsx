import { useCallback, useMemo } from "react";
import { useNavigate } from "react-router";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { ColumnVisibilityMenu } from "@/components/shared/ColumnVisibilityMenu";
import { PageHeader } from "@/components/shared/PageHeader";
import { PageContainer } from "@/components/shared/PageContainer";
import { CxpRouteDialogs } from "@/features/cxp/routes/_sections/CxpRouteDialogs";
import { CxpHeaderActions } from "@/features/cxp/routes/_sections/CxpHeaderActions";
import { CxpMobileCard } from "@/features/cxp/routes/_sections/CxpMobileCard";
import { usePermissions, useColumnVisibility, useDocumentTitle } from "@/hooks/shared";
import {
  useFacturasCxP,
  useEliminarFacturaProveedor,
  useCxpPageState,
  useCxpDeepLinks,
} from "@/features/cxp/hooks";
import { buildCxPColumns } from "@/features/cxp/components/cxpColumns";
import { CxpFiltros } from "@/features/cxp/components/CxpFiltros";
import { CxpKpiCards } from "@/features/cxp/components/CxpKpiCards";
import { TooltipProvider } from "@/components/ui/tooltip";
import { CXP_COL_DEFAULTS, CXP_COL_OPTIONS } from "@/features/cxp/routes/_config/cxpColumnConfig";

import type { FacturaCxP } from "@/features/cxp/services";
import { exportarCxpCsv } from "@/features/cxp/routes/_helpers/exportarCxpCsv";
import { CxpEmptyState } from "@/features/cxp/components/CxpEmptyState";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { ordenarFacturasCxP } from "@/features/cxp/services/proveedorFacturas.orden";

export default function Cxp() {
  useDocumentTitle("Facturas de proveedor");
  const { canCapturarFacturaProveedor } = usePermissions();
  const f = useCxpPageState();
  const navigate = useNavigate();
  const abrirDetalle = useCallback(
    (fact: FacturaCxP) => navigate(`/compras/facturas/${fact.id}`),
    [navigate],
  );

  const { data = [], isLoading, isError, refetch, kpis } = useFacturasCxP(f.queryArgs);
  const eliminar = useEliminarFacturaProveedor();

  useCxpDeepLinks({ data, isLoading, onOpenDetalle: abrirDetalle });

  const columns = useMemo(() => buildCxPColumns(), []);
  const colVis = useColumnVisibility("cxp-facturas-columns", CXP_COL_DEFAULTS);

  const totalPages = Math.max(1, Math.ceil(data.length / f.pageSize));
  // Una página fuera de rango (deep link viejo, o menos resultados tras
  // filtrar) mostraba una tabla vacía aunque hubiera coincidencias.
  const pageActual = Math.min(f.page, totalPages - 1);
  // El orden se aplica al conjunto COMPLETO y después se corta la página:
  // antes TanStack ordenaba sólo las filas ya cortadas y "ordenar por folio"
  // acomodaba únicamente las 100 visibles.
  const dataOrdenada = useMemo(
    () => ordenarFacturasCxP(data, f.sortKey, f.sortDir),
    [data, f.sortKey, f.sortDir],
  );
  const pageData = useMemo(
    () => dataOrdenada.slice(pageActual * f.pageSize, (pageActual + 1) * f.pageSize),
    [dataOrdenada, pageActual, f.pageSize],
  );
  // Las canceladas se ocultan por defecto (ver `incluirCanceladasCxP`): sin
  // aviso el usuario cree que faltan facturas.
  const canceladasOcultas = f.estatus === "todos" && !f.search.trim();

  // Máquina de estados excluyente: antes un error de carga dejaba `data` en []
  // y se montaba el empty state, ocultando el botón "Reintentar".
  const estado: "loading" | "error" | "empty" | "data" = isLoading
    ? "loading"
    : isError
      ? "error"
      : data.length === 0 && !f.hayFiltros
        ? "empty"
        : "data";


  return (
    <PageContainer width="wide">
      <PageHeader
        title="Facturas de proveedor"
        description="Cuentas por Pagar — facturas recibidas y su saldo pendiente"
        actions={
          <CxpHeaderActions
            puedeCapturar={canCapturarFacturaProveedor}
            puedeExportar={data.length > 0}
            onExportar={() => exportarCxpCsv(dataOrdenada)}
            onCapturar={() => f.setOpenNueva(true)}
          />
        }
      />

      {estado !== "error" && <CxpKpiCards kpis={kpis} data={data} />}

      <Card>
        <CardContent className="flex items-start gap-2 p-4 short:p-3">
          <div className="min-w-0 flex-1">
            <CxpFiltros
              search={f.search} onSearchChange={f.setSearch}
              estatus={f.estatus} onEstatusChange={f.setEstatus}
              moneda={f.moneda} onMonedaChange={f.setMoneda}
              origen={f.origen} onOrigenChange={f.setOrigen}
              aprobacion={f.aprobacion} onAprobacionChange={f.setAprobacion}
              proveedorId={f.proveedorId} onProveedorChange={f.setProveedorId}
              categoriaPresupuestoId={f.categoriaPresupuestoId} onCategoriaPresupuestoChange={f.setCategoriaPresupuestoId}
              fechaDesde={f.fechaDesde} onFechaDesdeChange={f.setFechaDesde}
              fechaHasta={f.fechaHasta} onFechaHastaChange={f.setFechaHasta}
            />
          </div>
          <div className="hidden shrink-0 md:block">
            <ColumnVisibilityMenu
              options={CXP_COL_OPTIONS}
              visibility={colVis.visibility}
              onToggle={colVis.toggle}
              onReset={colVis.reset}
              isCustom={colVis.isCustom}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-0">
          {estado === "data" && canceladasOcultas && (
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-4 py-2 text-body-sm text-muted-foreground">
              <span>Las facturas canceladas no se muestran en esta vista.</span>
              <Button
                variant="link"
                size="sm"
                className="h-auto p-0 text-body-sm"
                onClick={() => f.setEstatus("Cancelada")}
              >
                Ver canceladas
              </Button>
            </div>
          )}
          {estado === "error" ? (
            <ErrorStateInline
              message="No pudimos cargar las facturas de proveedor. Revisa tu conexión e inténtalo de nuevo."
              onRetry={() => refetch()}
              className="m-4"
            />
          ) : estado === "empty" ? (
            <CxpEmptyState canEdit={canCapturarFacturaProveedor} onCapturar={() => f.setOpenNueva(true)} />
          ) : (
            <TooltipProvider delayDuration={200}>
              <ResponsiveDataTable
                columns={columns}
                data={pageData}
                isLoading={isLoading}
                isError={isError}
                onRetry={() => refetch()}
                emptyMessage="No hay facturas que coincidan con los filtros"
                rowKey={(f) => f.id}
                density={TABLE_DENSITY.listado}
                // `server` = TanStack no reordena las filas que recibe; el
                // orden lo aplica la pantalla sobre la lista completa.
                sortMode="server"
                controlledSort={{ key: f.sortKey, dir: f.sortDir }}
                onSortChange={f.setSort}
                onRowClick={abrirDetalle}
                stickyHeader
                columnVisibility={colVis.visibility}
                onColumnVisibilityChange={(updater) => {
                  const next = typeof updater === "function" ? updater(colVis.visibility) : updater;
                  colVis.setVisibility(next);
                }}
                pagination={{
                  page: pageActual,
                  totalPages,
                  onPageChange: f.setPage,
                  pageSize: f.pageSize,
                  onPageSizeChange: f.setPageSize,
                  pageSizeOptions: [50, 100, 200],
                  total: data.length,
                  hideWhenSinglePage: true,
                }}
                mobileCard={(fact) => <CxpMobileCard factura={fact} />}
              />
            </TooltipProvider>
          )}
        </CardContent>
      </Card>

      <CxpRouteDialogs
        f={f}
        data={data}
        isPendingEliminar={eliminar.isPending}
        onConfirmEliminar={async () => {
          if (!f.aEliminar) return;
          // P2-5: cerrar sólo si se eliminó; si falla, el hook notifica y se reintenta.
          try { await eliminar.mutateAsync(f.aEliminar.id); f.setAEliminar(null); } catch { /* notificado */ }
        }}
      />
    </PageContainer>
  );
}
