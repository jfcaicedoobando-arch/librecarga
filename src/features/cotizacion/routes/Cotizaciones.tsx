import { useMemo, useDeferredValue } from "react";
// YG-03: paginación/filtros server-side vía `useServerPagedList`, encapsulado
// en `useCotizacionesPageController` (mismo primitivo que CRM/bandejas).
import { useNavigate } from "react-router";
import { useDuplicarCotizacion } from "@/features/cotizacion/hooks/useCotizacionVersiones";
import { Plus } from "lucide-react";
import { FloatingActionButton } from "@/components/shared/FloatingActionButton";
import { CotizacionesIndicadores } from "@/features/cotizacion/components/CotizacionesKpis";
import { Card, CardContent } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { CotizacionMobileCard } from "@/features/cotizacion/components/CotizacionMobileCard";
import { subtotalesDeFila } from "@/features/cotizacion/components/columnsParts/subtotalesDeFila";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Seo } from "@/components/shared/Seo";
import { pluralizar } from "@/lib/format/pluralizar";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import { CotizacionesFiltersBar } from "@/features/cotizacion/components/CotizacionesFiltersBar";
import { CargaGuard } from "@/components/shared/states/CargaGuard";
import { useCotizacionesPageController } from "@/features/cotizacion/hooks";
import { buildCotizacionesColumns } from "@/features/cotizacion/components/cotizacionesColumns";
import { SegmentoTabs } from "@/features/cotizacion/components/CotizacionesFilterSelects";
import { CotizacionesPageActions } from "@/features/cotizacion/components/CotizacionesPageActions";
import { usePermissions } from "@/hooks/shared";
import { useTcInicial } from "@/features/catalogos/hooks/useTcInicial";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { CotizacionesBannerOrigen } from "@/features/cotizacion/components/CotizacionesBannerOrigen";

function resumenListado({ isLoading, isError, total }: Pick<ReturnType<typeof useCotizacionesPageController>, "isLoading" | "isError" | "total">) {
  if (isLoading || isError) return undefined;
  return `${pluralizar(total, "cotización", { plural: "cotizaciones" })} ${total === 1 ? "encontrada" : "encontradas"}`;
}

export default function Cotizaciones() {
  const c = useCotizacionesPageController();
  const navigate = useNavigate();
  const duplicar = useDuplicarCotizacion();
  const { canDuplicateCotizacion, canDeleteCotizacion } = usePermissions();
  const { data: tcInicial } = useTcInicial();

  const deferredPaginated = useDeferredValue(c.paginated);

  const columns = useMemo(
    () =>
      buildCotizacionesColumns({
        canDuplicar: canDuplicateCotizacion,
        canEliminar: canDeleteCotizacion,
        puedeOrdenarCliente: c.segmento === "clientes",
        onEliminar: c.setCotizacionAEliminar,
        onDuplicar: (id: string) =>
          duplicar.mutate(id, {
            onSuccess: (newId) => navigate(`/cotizaciones/${newId}/editar`),
          }),
        usdMxn: tcInicial?.usdMxn,
        // Sin el TC de EUR, las cotizaciones en euros no son comparables y
        // se ordenan al final en vez de convertirse con el TC de USD.
        eurMxn: tcInicial?.eurMxn,
      }),
    [
      canDuplicateCotizacion,
      canDeleteCotizacion,
      c.segmento,
      c.setCotizacionAEliminar,
      duplicar,
      navigate,
      tcInicial?.usdMxn,
      tcInicial?.eurMxn,
    ],
  );

  return (
    <PageContainer width="wide">
      <Seo title="Cotizaciones · Libre Carga" description="Consulta, filtra y da seguimiento a tus cotizaciones." />
      <PageHeader
        title="Cotizaciones"
        description={resumenListado(c)}
        actions={
          <CotizacionesPageActions
            canEdit={c.canEdit}
            totalFiltrado={c.total}
            actualizandoResultados={c.actualizandoResultados}
            exportando={c.exportando}
            onExportar={c.exportar}
            onNueva={c.irANueva}
          />
        }
      />

      <CotizacionesBannerOrigen
        hayAceptadas={c.soloAceptadasSinEmbarque
          ? c.isLoading || c.isError || c.total > 0
          : c.kpis && c.kpis.aceptadas > 0}
        onNuevaCotizacion={c.canEdit ? c.irANueva : undefined}
      />
      <CotizacionesIndicadores
        kpis={c.kpis} segmento={c.segmento}
        isError={c.errorAgregados} isFetching={c.consultandoAgregados}
        onRetry={() => void c.reintentarAgregados()}
      />

      {!c.soloMisReaprobaciones && (
        <SegmentoTabs
          value={c.segmento}
          conteos={c.segmentoConteos}
          onChange={(v) => c.setFilter("segmento", v)}
        />
      )}

      <Card>
        <CardContent className="p-4">
          <CotizacionesFiltersBar {...c} />
        </CardContent>
      </Card>

      <CargaGuard
        isLoading={c.isLoading} isError={c.isError} onRetry={() => c.refetch()}
        errorTitle="No se pudieron cargar las cotizaciones"
        errorDescription={c.errorDescription}
      >
      <Card>
        <CardContent className="p-0">
          <ResponsiveDataTable
            columns={columns}
            // Al cambiar de segmento/filtro, la consulta anterior sigue en
            // `deferredPaginated` (placeholder); vaciar `data` hace que el
            // esqueleto se pinte en vez de filas del segmento equivocado.
            data={c.isPlaceholderData ? [] : deferredPaginated}
            // R-06: mientras el valor diferido va por detrás de la consulta real
            // seguimos mostrando el esqueleto; si no, la tabla parpadeaba a
            // "No se encontraron cotizaciones" con los KPIs ya en 3.
            // `isPlaceholderData`: al cambiar de pestaña/filtro, TanStack sirve
            // las filas de la consulta anterior; el esqueleto evita operar
            // sobre filas del segmento equivocado.
            isLoading={c.isLoading || c.isPlaceholderData || deferredPaginated !== c.paginated}
            emptyMessage={c.soloMisReaprobaciones
              ? "No se encontraron cotizaciones pendientes de reaprobación"
              : "No se encontraron cotizaciones"}
            getRowHref={(r) => `/cotizaciones/${r.id}`}
            onRowMouseEnter={(r) => c.prefetchCotizacion(r.id)}
            rowKey={(r) => r.id}
            density={TABLE_DENSITY.listado}
            tableClassName="w-full table-fixed"
            className="pb-24 sm:pb-0"
            mobileCard={(r) => (
              <CotizacionMobileCard
                folio={r.folio}
                clienteNombre={(r.es_prospecto ? r.prospecto_empresa : r.cliente_nombre) ?? null}
                createdAt={r.created_at ?? null}
                estado={r.estado}
                subtotales={subtotalesDeFila(r)}
                esProspecto={r.es_prospecto === true}
                canDuplicar={canDuplicateCotizacion}
                canEliminar={canDeleteCotizacion}
                onDuplicar={() => duplicar.mutate(r.id, {
                  onSuccess: (newId) => navigate(`/cotizaciones/${newId}/editar`),
                })}
                onEliminar={() => c.setCotizacionAEliminar(r.id)}
              />
            )}
            pagination={c.pagination}
            controlledSort={c.controlledSort}
            onSortChange={c.setSort}
          />
        </CardContent>
      </Card>
      </CargaGuard>

      <DoubleConfirmDeleteDialog
        open={!!c.cotizacionAEliminar}
        onOpenChange={(open) => { if (!open) c.setCotizacionAEliminar(null); }}
        entityName="cotización"
        description="La cotización dejará de aparecer en los listados activos y se enviará a la papelera."
        finalDescription="Confirma el envío de esta cotización a la papelera. Un administrador podrá revisar su recuperación desde Papelera."
        confirmLabel="Enviar a la papelera"
        onConfirm={c.confirmarEliminar}
        isPending={c.isDeleting}
      />

      {c.canEdit && (
        <FloatingActionButton
          onClick={c.irANueva}
          icon={<Plus className="h-6 w-6" />}
          label="Nueva cotización"
        />
      )}
    </PageContainer>
  );
}
