/**
 * Tabla paginada de hallazgos de auditoría — ensamblador delgado.
 * Composición: Filtros + Tabla + Paginación + Diálogo de revisión.
 * El estado vive en `useHallazgosTablaState`.
 */
import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Hint } from "@/components/shared/Hint";
import { useAuth } from "@/lib/contexts/AuthContext";
import { EDITAR_AUDITORIA_REVISIONES, hasRole } from "@/lib/access/permissionMatrix";
import type { AppRole } from "@/types/appRole";
import { revisionKey } from "@/features/auditoria/hooks";
import { useHallazgosTablaState, type UseHallazgosTablaStateOptions } from "@/features/auditoria/hooks";
import { MarcarRevisadoDialog } from "@/features/auditoria/components/MarcarRevisadoDialog";
import { AsignarResponsableDialog } from "@/features/auditoria/components/AsignarResponsableDialog";
import { MarcarRevisadosBulkDialog } from "@/features/auditoria/components/MarcarRevisadosBulkDialog";
import { HallazgosBulkBar } from "@/features/auditoria/components/HallazgosBulkBar";
import { HallazgosFiltros } from "./HallazgosFiltros";
import { HallazgosTabla } from "./HallazgosTabla";
import PaginationControls from "@/components/shared/PaginationControls";
import { PAGE_SIZE_OPTIONS } from "./hallazgosTablaConfig";
import type { HallazgoAuditoria } from "@/features/auditoria/types";

interface Props {
  hallazgos: HallazgoAuditoria[];
  /** Si es true, default = "todos"; si es false (default), default = "pendientes". */
  mostrarRevisadosDefault?: boolean;
  /** Filtros iniciales (drill-down desde la vista ejecutiva). */
  initialFilters?: UseHallazgosTablaStateOptions;
  onFiltradosChange?: (rows: HallazgoAuditoria[]) => void;
}

export function HallazgosTablaPaginada({
  hallazgos,
  mostrarRevisadosDefault = false,
  initialFilters,
  onFiltradosChange,
}: Props) {
  const { user, effectiveRole } = useAuth();
  const canWriteRevisiones = hasRole(EDITAR_AUDITORIA_REVISIONES, effectiveRole as AppRole | null);
  const state = useHallazgosTablaState(hallazgos, mostrarRevisadosDefault, initialFilters);
  const [dialogHallazgo, setDialogHallazgo] = useState<HallazgoAuditoria | null>(null);
  const [asignarHallazgo, setAsignarHallazgo] = useState<HallazgoAuditoria | null>(null);
  const [bulkOpen, setBulkOpen] = useState(false);

  useEffect(() => {
    onFiltradosChange?.(state.filtrados);
  }, [onFiltradosChange, state.filtrados]);

  const hallazgosSeleccionados = useMemo(
    () => state.visibles.filter((h) => state.selectedIds.has(revisionKey(h))),
    [state.visibles, state.selectedIds],
  );

  return (
    <div className="space-y-3">
      {state.soloEtaVencida && (
        <div className="flex items-center gap-2">
          <Badge variant="destructive" className="gap-1.5">
            ETA vencida
            <Hint label="Quitar filtro de ETA vencida">
              <button
                type="button"
                aria-label="Quitar filtro de ETA vencida"
                onClick={() => state.setSoloEtaVencida(false)}
                className="rounded-sm opacity-80 hover:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-3 w-3" />
              </button>
            </Hint>
          </Badge>
          <span className="text-body-sm text-muted-foreground">
            Mostrando sólo hallazgos pendientes de embarques cuyo ETA ya pasó.
          </span>
        </div>
      )}
      <HallazgosFiltros
        filtros={state}
        conteo={{ filtrados: state.filtrados.length, total: state.totalHallazgos }}
      />

      {canWriteRevisiones && (
        <HallazgosBulkBar
          count={state.selectedIds.size}
          onMarcar={() => setBulkOpen(true)}
          onLimpiar={state.clearSelection}
        />
      )}

      <HallazgosTabla
        visibles={state.visibles}
        start={state.start}
        revisiones={state.revisiones}
        currentUserId={user?.id ?? null}
        canWriteRevisiones={canWriteRevisiones}
        onMarcarRevisado={setDialogHallazgo}
        onAsignarResponsable={setAsignarHallazgo}
        selectedIds={state.selectedIds}
        selectablesEnPagina={state.selectablesEnPagina}
        onToggleSelected={state.toggleSelected}
        onToggleAllVisible={state.toggleAllVisible}
      />

      {canWriteRevisiones && (
        <>
          <MarcarRevisadosBulkDialog
            open={bulkOpen}
            hallazgos={hallazgosSeleccionados}
            onOpenChange={setBulkOpen}
            onSuccess={state.clearSelection}
          />

          <MarcarRevisadoDialog
            hallazgo={dialogHallazgo}
            revisionExistente={
              dialogHallazgo ? state.revisiones?.get(revisionKey(dialogHallazgo)) ?? null : null
            }
            open={!!dialogHallazgo}
            onOpenChange={(o) => {
              if (!o) setDialogHallazgo(null);
            }}
          />

          <AsignarResponsableDialog
            hallazgo={asignarHallazgo}
            revisionExistente={
              asignarHallazgo ? state.revisiones?.get(revisionKey(asignarHallazgo)) ?? null : null
            }
            open={!!asignarHallazgo}
            onOpenChange={(o) => {
              if (!o) setAsignarHallazgo(null);
            }}
          />
        </>
      )}

      {/* Paginación estándar del ERP (base 0); el estado local es base 1. */}
      <PaginationControls
        page={state.currentPage - 1}
        totalPages={state.totalPages}
        onPageChange={(p) => state.setPage(p + 1)}
        pageSize={state.pageSize}
        onPageSizeChange={state.setPageSize}
        pageSizeOptions={[...PAGE_SIZE_OPTIONS]}
        total={state.filtrados.length}
      />
    </div>
  );
}
