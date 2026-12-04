/**
 * Carta garantía y tabulador de demoras del agente.
 *
 * Reutiliza el flujo de `CosteoNavieras` (NavieraCondicionForm + DemorasTarifaEditor).
 * v13.172.18: migrado a `DataTable` (Fase 5 homologación); onRowClick selecciona la fila
 * y abre el panel lateral con las condiciones.
 */
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Info, ShieldCheck } from "lucide-react";
import { PageHeader } from "@/components/shared/PageHeader";
import {
  useCondicionesNaviera,
  useNavierasCatalogo,
  useProveedoresNaviera,
} from "@/features/costeo/hooks/useNavieraCondiciones";
import { NavieraCondicionesDialog } from "@/features/costeo/components/NavieraCondicionesDialog";
import { combinarFilasNaviera, type FilaNaviera } from "@/features/costeo/types/filaNaviera";
import { useDocumentTitle, useIsMobile } from "@/hooks/shared";
import { ErrorState } from "@/components/shared/states/ErrorState";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Ship, SearchX } from "lucide-react";
import { NavieraFiltrosBar } from "@/features/costeo/components/NavieraFiltrosBar";
import { filtrarNavieras, type EstadoNavieraFiltro } from "@/features/costeo/lib/navierasFiltro";
import {
  useAgenteGarantiasColumns,
  AgenteGarantiaMobileCard,
} from "@/features/portal-agente/hooks/useAgenteGarantiasColumns";
import { useAgenteContext, useAgenteTarifas } from "@/features/portal-agente/hooks";
import { todayLocalISO } from "@/lib/date/today";
import { priorizarNavierasAgente } from "./_sections/agenteGarantiasPrioridad";
import { AgenteGarantiaRequisitoDialog } from "./_sections/AgenteGarantiaRequisitoDialog";

function ReintentarPrioridad({ pendiente, onRetry }: { pendiente: boolean; onRetry: () => void }) {
  return (
    <Button variant="link" size="sm" onClick={onRetry} loading={pendiente}>
      {pendiente ? "Actualizando prioridad…" : "Reintentar tarifas"}
    </Button>
  );
}

function EstadoPrioridadNavieras({
  errorTar, loadingTar, fetchingTar, enTarifasCount, totalCount, onRetry,
}: {
  errorTar: boolean; loadingTar: boolean; fetchingTar: boolean;
  enTarifasCount: number; totalCount: number; onRetry: () => void;
}) {
  if (errorTar) {
    return (
      <p className="text-body-sm text-muted-foreground">
        No se pudieron priorizar tus navieras; se muestra el catálogo completo.{" "}
        <ReintentarPrioridad pendiente={fetchingTar} onRetry={onRetry} />
      </p>
    );
  }
  return (
    <p className="text-body-sm text-muted-foreground">
      {loadingTar ? "Revisando tus tarifas para priorizar navieras…"
        : `Navieras con tarifas vigentes o programadas: ${enTarifasCount} (se muestran primero) · Catálogo completo: ${totalCount}`}
    </p>
  );
}

function useGarantiasQueries() {
  const contexto = useAgenteContext();
  const ctx = contexto.data;
  const nav = useNavierasCatalogo();
  const cond = useCondicionesNaviera(ctx?.organizationId);
  const prov = useProveedoresNaviera();
  const tar = useAgenteTarifas();
  const proveedorFijo = ctx?.proveedorId ? { id: ctx.proveedorId, nombre: ctx.agenteNombre } : undefined;
  return {
    ctx, nav, cond, prov, tar, proveedorFijo,
    proveedorDisponible: Boolean(proveedorFijo) || (prov.data?.length ?? 0) > 0,
    cargandoProveedor: contexto.isLoading || prov.isLoading,
    hayErrorCatalogo: nav.isError || cond.isError || prov.isError,
  };
}

export default function AgenteGarantias() {
  useDocumentTitle('Carta Garantía y Demoras');
  const { ctx, nav, cond, prov, tar, proveedorFijo, proveedorDisponible, cargandoProveedor, hayErrorCatalogo } = useGarantiasQueries();
  const [seleccion, setSeleccion] = useState<FilaNaviera | null>(null);
  const isMobile = useIsMobile();
  const seleccionarFila = useMemo(() => isMobile ? undefined : setSeleccion, [isMobile]);
  const [busqueda, setBusqueda] = useState("");
  const [estado, setEstado] = useState<EstadoNavieraFiltro>("todos");

  const filas: FilaNaviera[] = useMemo(
    () => combinarFilasNaviera(nav.data ?? [], cond.data ?? []),
    [nav.data, cond.data],
  );

  const hoy = todayLocalISO();
  const prioridad = useMemo(
    () => priorizarNavierasAgente(filas, tar.isError ? [] : (tar.data ?? []), hoy),
    [filas, tar.data, hoy, tar.isError],
  );
  const filasFiltradas = useMemo(
    () => filtrarNavieras(prioridad.filas, busqueda, estado),
    [prioridad.filas, busqueda, estado],
  );

  const limpiarFiltros = () => {
    setBusqueda("");
    setEstado("todos");
  };

  const columns = useAgenteGarantiasColumns(setSeleccion, proveedorDisponible, prioridad.ids);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={<ShieldCheck className="h-6 w-6 text-accent" />}
        title="Carta garantía y demoras"
        description="Mantén actualizada tu carta garantía y el tabulador escalonado de demoras por naviera."
      />

      <Card className="p-3 flex items-start gap-2 bg-muted/40">
        <Info className="h-4 w-4 mt-0.5 text-muted-foreground shrink-0" />
        <p className="text-xs text-muted-foreground">
          <strong>¿Por qué importa?</strong> La carta garantía vigente permite que tus tarifas
          aparezcan como prioritarias en el comparador de cotizaciones. Si vence, el sistema
          marca tus tarifas con un aviso amarillo. El tabulador escalonado define cuánto cobra la
          naviera por cada día extra de demora (después de los días libres).
        </p>
      </Card>

      {hayErrorCatalogo ? (
        <ErrorState
          onRetry={() => {
            void nav.refetch();
            void cond.refetch();
            void prov.refetch();
          }}
        />
      ) : (
        <>
          {!cargandoProveedor && !proveedorDisponible && (
            <Alert variant="warning">
              <Info className="h-4 w-4" />
              <AlertTitle>Proveedor Naviera pendiente</AlertTitle>
              <AlertDescription>
                No hay proveedores tipo Naviera disponibles. Pide a Operaciones que dé de alta
                y vincule el proveedor correspondiente. Usa «Ver requisito» para identificar la naviera.
              </AlertDescription>
            </Alert>
          )}
          <NavieraFiltrosBar
            busqueda={busqueda}
            onBusquedaChange={setBusqueda}
            estado={estado}
            onEstadoChange={setEstado}
          />
          <EstadoPrioridadNavieras
            errorTar={tar.isError}
            loadingTar={tar.isLoading}
            fetchingTar={tar.isFetching}
            enTarifasCount={prioridad.ids.size}
            totalCount={filas.length}
            onRetry={() => void tar.refetch()}
          />
          <ResponsiveDataTable<FilaNaviera>
            columns={columns}
            data={filasFiltradas}
            rowKey={(f) => f.naviera_id}
            isLoading={nav.isLoading || cond.isLoading || cargandoProveedor}
            onRowClick={seleccionarFila}
            rowClassName={(f) => (seleccion?.naviera_id === f.naviera_id ? "bg-accent/40" : "")}
            mobileCard={(f) => <AgenteGarantiaMobileCard fila={f} onConfigurar={setSeleccion} proveedorDisponible={proveedorDisponible} enTarifas={prioridad.ids.has(f.naviera_id)} />}
            emptyState={
              filas.length === 0 ? (
                <EmptyStateInline icon={Ship} message="Sin navieras configuradas." />
              ) : (
                <EmptyStateInline
                  icon={SearchX}
                  message="Sin resultados para tu búsqueda o filtro."
                  action={{ label: "Limpiar filtros", onClick: limpiarFiltros }}
                />
              )
            }
          />
        </>
      )}

      {proveedorDisponible ? <NavieraCondicionesDialog
        seleccion={seleccion}
        onOpenChange={(o) => !o && setSeleccion(null)}
        onSaved={() => setSeleccion(null)}
        organizationIdOverride={ctx?.organizationId}
        proveedorFijo={proveedorFijo}
      /> : <AgenteGarantiaRequisitoDialog seleccion={seleccion} onOpenChange={(o) => !o && setSeleccion(null)} />}
    </div>
  );
}
