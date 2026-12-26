/**
 * Tab Demoras — fechas reales por contenedor para el cálculo escalonado de demoras.
 *
 * v13.66.11: el RPC `calcular_demoras_embarque` ahora usa `fecha_descarga`,
 * `fecha_devolucion` y `dias_libres_override` de cada `embarque_contenedores`
 * (con fallback al timeline del embarque cuando están en NULL). Esta tab
 * permite capturar esos valores; un trigger AFTER UPDATE recalcula
 * automáticamente al guardar.
 */
import { useCallback, useMemo, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import EmptyState from "@/components/empty/EmptyState";
import { Clock } from "lucide-react";
import { useTabDemorasController } from "@/features/embarques/hooks/useTabDemorasController";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import { buildDemorasColumns } from "./_sections/tabDemorasColumns";
import { DemoraMobileCard } from "./_sections/DemoraMobileCard";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { useDirtyGuard } from "@/hooks/shared/useDirtyGuard";

interface Props {
  embarqueId: string;
  canEdit: boolean;
  soloConsulta?: boolean;
}

export function TabDemoras({ embarqueId, canEdit, soloConsulta = false }: Props) {
  const { rows, isLoading, isError, isFetching, refetch, drafts, savingId, setDraft, valorActual, guardar } =
    useTabDemorasController(embarqueId);
  const [invalidasPorFila, setInvalidasPorFila] = useState<Record<string, { descarga?: boolean; devolucion?: boolean }>>({});
  const onFechaInvalidChange = useCallback((id: string, campo: "descarga" | "devolucion", invalida: boolean) => {
    setInvalidasPorFila((prev) => (prev[id]?.[campo] === invalida ? prev : { ...prev, [id]: { ...prev[id], [campo]: invalida } }));
  }, []);
  const fechasInvalidas = useMemo(
    () => Object.fromEntries(Object.entries(invalidasPorFila).map(([id, v]) => [id, Boolean(v.descarga || v.devolucion)])),
    [invalidasPorFila],
  );

  const { guardDialog } = useDirtyGuard(Object.keys(drafts).length > 0 && !savingId);

  // VIS-CE-251-05: catálogo para mostrar el nombre del tipo aunque el valor
  // guardado sea un UUID.
  const { data: tiposContenedor = [] } = useTiposContenedor();

  const columns = useMemo(
    () => buildDemorasColumns({ canEdit, drafts, savingId, fechasInvalidas, onFechaInvalidChange, valorActual, setDraft, guardar, tiposContenedor }),
    [canEdit, drafts, savingId, fechasInvalidas, onFechaInvalidChange, valorActual, setDraft, guardar, tiposContenedor],
  );

  if (isLoading) return <EmptyStateInline loading message="Cargando contenedores…" />;

  return (
    <div className="space-y-4">
      {guardDialog}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle>Demoras por contenedor</CardTitle>
          <p className="text-body-sm text-muted-foreground mt-1">
            {soloConsulta ? "Fechas y demoras históricas de contenedores, conservadas en sólo consulta." : <>Captura la fecha real de descarga y devolución de cada contenedor para calcular las
            demoras con el tabulador de la naviera. Si dejas un campo vacío, usamos las fechas de la
            cronología del embarque. El campo "Días libres" solo sustituye el valor configurado de la naviera
            cuando lo capturas. Al guardar, recalculamos automáticamente los conceptos de demora.</>}
          </p>
        </CardHeader>
        <CardContent className="p-0">
          {isError ? (
            <ErrorStateInline
              title="No se pudieron consultar los contenedores"
              message="Reintenta para recuperar las fechas y demoras."
              onRetry={() => void refetch()}
              retrying={isFetching}
            />
          ) : (
            <ResponsiveDataTable
              columns={columns}
              data={rows}
              rowKey={(r) => r.id}
              density={TABLE_DENSITY.embebida}
              tableClassName="w-full"
              mobileCard={(row) => (
                <DemoraMobileCard
                  row={row}
                  canEdit={canEdit}
                  hasDraft={Boolean(drafts[row.id])}
                  savingId={savingId}
                  valorActual={valorActual}
                  setDraft={setDraft}
                  guardar={guardar}
                  tiposContenedor={tiposContenedor}
                />
              )}
              emptyState={
                <div className="p-6">
                  <EmptyState
                    icon={Clock}
                    title="Sin contenedores"
                    description={soloConsulta ? "No hay demoras históricas registradas." : "Agrega contenedores al embarque para capturar sus demoras."}
                  />
                </div>
              }
            />
          )}
        </CardContent>
      </Card>
    </div>
  );
}
