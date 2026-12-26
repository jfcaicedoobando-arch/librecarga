/**
 * CotizacionPlantillas — Gestión de plantillas de cotización (P2 cierre v13.296.0).
 * Refactor v13.297.4: tabla y dialog extraídos a `components/plantillas/*`.
 */
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { notifySuccess } from "@/lib/ui/appFeedback";
import { notifyError } from "@/lib/ui/appFeedback";
import { Sparkles } from "lucide-react";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import SearchInput from "@/components/shared/SearchInput";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import DoubleConfirmDeleteDialog from "@/components/shared/DoubleConfirmDeleteDialog";
import {
  useCotizacionPlantillas,
  useEliminarPlantilla,
  type CotizacionPlantilla,
  type PlantillaVisibilidad,
} from "@/features/cotizacion/hooks/useCotizacionPlantillas";
import { EditarPlantillaDialog } from "@/features/cotizacion/components/plantillas/EditarPlantillaDialog";
import { PlantillasTabla } from "@/features/cotizacion/components/plantillas/PlantillasTabla";
import { ListSkeleton } from "@/components/shared/states/ListSkeleton";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useDocumentTitle } from "@/hooks/shared";
import { ErrorState } from "@/components/shared/states/ErrorState";
import EmptyState from "@/components/empty/EmptyState";

type FiltroVis = "todos" | PlantillaVisibilidad;

export default function CotizacionPlantillas() {
  useDocumentTitle("Plantillas de cotización");
  const navigate = useNavigate();
  const { organizationId } = useOrgActiva();
  const { data: plantillas = [], isLoading, isError, refetch } = useCotizacionPlantillas(organizationId);
  const eliminar = useEliminarPlantilla();

  const [busqueda, setBusqueda] = useState("");
  const [filtroVis, setFiltroVis] = useState<FiltroVis>("todos");
  const [editando, setEditando] = useState<CotizacionPlantilla | null>(null);
  const [aEliminar, setAEliminar] = useState<CotizacionPlantilla | null>(null);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return plantillas.filter((p) => {
      if (filtroVis !== "todos" && p.visibilidad !== filtroVis) return false;
      if (!q) return true;
      return (
        p.nombre.toLowerCase().includes(q) ||
        (p.descripcion ?? "").toLowerCase().includes(q)
      );
    });
  }, [plantillas, busqueda, filtroVis]);

  const handleEliminar = async () => {
    if (!aEliminar || !organizationId) return;
    try {
      await eliminar.mutateAsync({ id: aEliminar.id, organizationId });
      notifySuccess(undefined, { title: "Plantilla eliminada" });
      setAEliminar(null);
    } catch (err) {
      notifyError(undefined, {
        title: "No se pudo eliminar",
        error: err,
        method: "CotizacionPlantillas.eliminar",
      });
    }
  };

  return (
    <PageContainer>
      <PageHeader
        title="Plantillas de cotización"
        description="Reutiliza cotizaciones frecuentes. Las plantillas se aplican desde el paso 1 del asistente."
        icon={<Sparkles className="h-5 w-5" />}
        actions={
          <Button asChild>
            <Link to="/cotizaciones/nueva">
              Nueva cotización
            </Link>
          </Button>
        }
      />

      <Card>
        <CardContent density="compact" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              placeholder="Buscar por nombre o descripción…"
              value={busqueda}
              onChange={setBusqueda}
              className="w-full md:max-w-xs"
              aria-label="Buscar plantilla"
            />
            <Select value={filtroVis} onValueChange={(v) => setFiltroVis(v as FiltroVis)}>
              <SelectTrigger className="w-[180px]" aria-label="Filtrar visibilidad">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="todos">Todas</SelectItem>
                <SelectItem value="yo">Sólo mías</SelectItem>
                <SelectItem value="org">Toda la organización</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-body-sm text-muted-foreground ml-auto">
              {filtradas.length} de {plantillas.length} {plantillas.length === 1 ? "plantilla" : "plantillas"}
            </span>
          </div>

          {isError ? (
            <ErrorState onRetry={() => void refetch()} />
          ) : isLoading ? (
            <ListSkeleton variant="card" rows={3} />
          ) : filtradas.length === 0 ? (
            <EmptyState
              icon={Sparkles}
              title={plantillas.length === 0 ? "Aún no has guardado plantillas" : "Sin resultados con esos filtros"}
              description={
                plantillas.length === 0
                  ? "Guarda tu primera plantilla desde el diálogo «Cotización guardada» al terminar el asistente."
                  : "Ajusta la búsqueda o cambia el filtro de visibilidad."
              }
              primaryAction={
                plantillas.length === 0
                  ? undefined
                  : {
                      label: busqueda.trim() ? "Limpiar búsqueda" : "Ver todas las plantillas",
                      variant: "outline",
                      onClick: () => {
                        if (busqueda.trim()) setBusqueda("");
                        else setFiltroVis("todos");
                      },
                    }
              }
            />
          ) : (
            <PlantillasTabla
              key={`${busqueda}|${filtroVis}`}
              plantillas={filtradas}
              onEditar={setEditando}
              onEliminar={setAEliminar}
              onUsar={({ id }) => navigate({
                pathname: "/cotizaciones/nueva",
                search: new URLSearchParams({ plantilla: id }).toString(),
              })}
            />
          )}
        </CardContent>
      </Card>

      {editando && (
        <EditarPlantillaDialog
          plantilla={editando}
          organizationId={organizationId}
          open={!!editando}
          onOpenChange={(o) => { if (!o) setEditando(null); }}
        />
      )}

      <DoubleConfirmDeleteDialog
        open={!!aEliminar}
        onOpenChange={(o) => { if (!o) setAEliminar(null); }}
        entityName={aEliminar?.nombre ?? ""}
        description="Esta acción elimina la plantilla. Las cotizaciones ya creadas con ella no se ven afectadas."
        onConfirm={handleEliminar}
        isPending={eliminar.isPending}
      />
    </PageContainer>
  );
}
