import { StatusBadge } from "@/components/shared/StatusBadge";
import { Card, CardContent } from "@/components/ui/card";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { calcularEstadoEmbarque } from "@/features/embarques/domain/embarque";
import { getOrigen, getDestino } from "@/lib/formatters";
import EmbarqueCard from "@/features/portal/components/EmbarqueCard";
import EmptyState from "@/components/empty/EmptyState";
import { Button } from "@/components/ui/button";
import { PortalPageShell } from "@/features/portal/components/layout/PortalPageShell";
import { PortalFiltersBar } from "@/features/portal/components/filtros/PortalFiltersBar";
import { PortalEmbarquesMobileFilters } from "@/features/portal/components/PortalEmbarquesMobileFilters";
import { Ship, Package, ChevronDown } from "lucide-react";
import { usePortalEmbarquesController } from "@/features/portal/hooks";
import { useIsMobile, useDocumentTitle } from "@/hooks/shared";
import { LoadingState } from "@/components/shared/states/LoadingState";

export default function PortalEmbarques() {
  useDocumentTitle('Mis Embarques');
  const isMobile = useIsMobile();
  const {
    isLoading,
    isError,
    errorCuentas,
    hayMas, cargandoMas, errorCargandoMas, cargarMas,
    refetch,
    embarques,
    filtered,
    grouped,
    estados,
    modos,
    search,
    setSearch,
    filtroEstado,
    setFiltroEstado,
    filtroModo,
    setFiltroModo,
  } = usePortalEmbarquesController();

  const hayFiltro = Boolean(search) || filtroEstado !== "todos" || filtroModo !== "todos";

  // UI-4: el encabezado del portal se pinta SIEMPRE; carga y error viven dentro
  // del shell (antes el early-return dejaba la pantalla sin título ni contexto).
  if (isLoading || isError) {
    return (
      <PortalPageShell icon={<Ship className="h-6 w-6 text-accent" />} title="Mis Embarques">
        <LoadingState
          label="Cargando tus embarques…"
          error={isError}
          onRetry={() => { void refetch(); }}
          errorLabel={errorCuentas ? "No pudimos cargar tus cuentas vinculadas" : "No pudimos cargar tus embarques."}
        />
      </PortalPageShell>
    );
  }

  return (
    <PortalPageShell
      icon={<Ship className="h-6 w-6 text-accent" />}
      title="Mis Embarques"
      actions={<span className="text-body text-muted-foreground tabular-nums">{filtered.length} de {embarques.length}</span>}
    >

      <PortalFiltersBar
        search={search}
        onSearchChange={setSearch}
        searchPlaceholder="Buscar por expediente, ruta…"
        selects={[
          {
            value: filtroEstado,
            onChange: setFiltroEstado,
            options: estados,
            placeholder: "Estado",
            allLabel: "Todos los estados",
          },
          {
            value: filtroModo,
            onChange: setFiltroModo,
            options: modos,
            placeholder: "Modo",
            allLabel: "Todos los modos",
            icon: <Ship className="h-3.5 w-3.5 mr-1.5 text-muted-foreground" />,
            width: "sm:w-[180px]",
          },
        ]}
      />

      <PortalEmbarquesMobileFilters
        search={search}
        onSearchChange={setSearch}
        estados={estados}
        modos={modos}
        filtroEstado={filtroEstado}
        setFiltroEstado={setFiltroEstado}
        filtroModo={filtroModo}
        setFiltroModo={setFiltroModo}
      />


      {hayMas && (
        <p className="text-body-sm text-muted-foreground">La búsqueda y los filtros aplican a los registros cargados.</p>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon={Ship}
          title={hayFiltro ? "No se encontraron embarques" : "Aún no tienes embarques"}
          description={descripcionListaVacia(hayMas, hayFiltro)}
          primaryAction={hayFiltro ? {
            label: "Limpiar filtros",
            variant: "outline",
            onClick: () => { setSearch(""); setFiltroEstado("todos"); setFiltroModo("todos"); },
          } : undefined}
        />
      ) : (
        <div className="grid gap-3">
          {grouped.map(([key, items]) => {
            if (items.length === 1) {
              const e = items[0];
              return <EmbarqueCard key={e.id} e={e} />;
            }
            const statusCounts = items.reduce((acc, item) => {
              const st = calcularEstadoEmbarque(item.modo, item.tipo, item.etd, item.eta, item.estado);
              acc[st] = (acc[st] || 0) + 1;
              return acc;
            }, {} as Record<string, number>);
            const firstItem = items[0];
            const ruta = `${getOrigen(firstItem)} → ${getDestino(firstItem)}`;
            return (
              <Collapsible key={key} defaultOpen={!isMobile}>
                <Card className="border-dashed bg-muted/30 overflow-hidden">
                  <CollapsibleTrigger className="w-full cursor-pointer group rounded-t-xl focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring">
                    <CardContent className="p-3 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex flex-col gap-0.5 text-left min-w-0">
                        <div className="flex items-center gap-2 text-body font-bold text-foreground">
                          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-data-[state=closed]:-rotate-90" />
                          <Package aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <span className="truncate font-mono">{firstItem.expediente}</span>
                          <span className="text-body-sm font-normal text-muted-foreground shrink-0">· {items.length} embarques</span>
                        </div>
                        <p className="text-body-sm text-muted-foreground ml-6 sm:ml-10 truncate">{ruta}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 ml-6 sm:ml-0 shrink-0">
                        {Object.entries(statusCounts).map(([estado, count]) => (
                          <StatusBadge
                            key={estado}
                            domain="embarque"
                            status={estado}
                            label={`${count} ${estado}`}
                            className="text-label px-2 py-0.5"
                          />
                        ))}
                      </div>
                    </CardContent>
                  </CollapsibleTrigger>
                  <CollapsibleContent className="overflow-hidden data-[state=open]:animate-accordion-down data-[state=closed]:animate-accordion-up">
                    <div className="px-3 pb-3 grid gap-2.5">
                      {items.map((e) => (
                        <EmbarqueCard key={e.id} e={e} />
                      ))}
                    </div>
                  </CollapsibleContent>
                </Card>
              </Collapsible>
            );
          })}
        </div>
      )}
      {hayMas && (
        <div className="flex flex-col items-center gap-2 pt-1">
          {errorCargandoMas && (
            <p role="alert" className="text-body-sm text-destructive">
              No pudimos cargar más embarques.
            </p>
          )}
          <Button variant="outline" className="min-h-11 sm:min-h-9" loading={cargandoMas} onClick={() => void cargarMas()}>
            Cargar más embarques
          </Button>
        </div>
      )}
    </PortalPageShell>
  );
}

function descripcionListaVacia(hayMas: boolean, hayFiltro: boolean) {
  if (hayMas) return "Carga más embarques para buscar en más registros.";
  if (hayFiltro) return "Ajusta los filtros o busca con otro término.";
  return "Aquí darás seguimiento a tus embarques: ruta, fechas estimadas y documentos.";
}
