/**
 * Tabla de tarifas marítimas (cuerpo de CosteoTarifas).
 * v13.172.17: migrado a `DataTable` (Fase 4 homologación); preserva
 * aprobación rápida inline y highlight de mejor precio.
 * v13.182.0: columnas extraídas a `_sections/tarifasColumns.tsx` (Wave 2).
 */
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { ResponsiveDataTable } from "@/components/shared/dataTable/ResponsiveDataTable";
import { DialogRechazarTarifa } from "./DialogRechazarTarifa";
import { useAprobacionTarifa } from "../hooks/useAprobacionTarifa";
import { buildTarifasColumns, type TarifaRow } from "./_sections/tarifasColumns";
import { AccionesTarifaCell, EstadoTarifaCell, TotalTarifaCell } from "./_sections/tarifasColumns.cells";
import { destinoDe, origenDe, rutaCorta } from "../utils/puertoLabel";
import { formatVigencia } from "../routes/CosteoTarifas.helpers";
import { esTarifaElegible } from "@/features/costeo/utils/tarifasAgrupacion";
import { todayLocalISO } from "@/lib/date/today";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { useLocalPagination } from "@/hooks/shared";

interface Props {
  tarifas: TarifaRow[];
  isLoading: boolean;
  onEditar: (id: string) => void;
  onDuplicar: (id: string) => void;
  onEliminar: (id: string) => void;
}

export function CosteoTarifasTable({ tarifas, isLoading, onEditar, onDuplicar, onEliminar }: Props) {
  const { aprobar, rechazar, reactivar } = useAprobacionTarifa();
  const [rechazandoId, setRechazandoId] = useState<string | null>(null);
  const { pageRows, pagination } = useLocalPagination(tarifas, 50);
  const mejorPorGrupo = useMemo(() => {
    const hoy = todayLocalISO();
    const map = new Map<string, number>();
    for (const t of tarifas) {
      if (!esTarifaElegible(t, hoy)) continue;
      const k = `${t.ruta_id}|${t.tipo_contenedor_id}`;
      const prev = map.get(k);
      if (prev == null || t.total_comparable < prev) map.set(k, t.total_comparable);
    }
    return map;
  }, [tarifas]);

  const deps = useMemo(
    () => ({
      mejorPorGrupo,
      aprobarPending: aprobar.isPending,
      reactivarPending: reactivar.isPending,
      onEditar, onDuplicar, onEliminar,
      onAprobar: (id: string) => aprobar.mutate({ id }),
      onRechazar: (id: string) => setRechazandoId(id),
      onReactivar: (id: string) => reactivar.mutate(id),
    }),
    [mejorPorGrupo, aprobar, reactivar, onEditar, onDuplicar, onEliminar],
  );

  const columns = useMemo(() => buildTarifasColumns(deps), [deps]);

  return (
    <Card>
      <ResponsiveDataTable<TarifaRow>
        columns={columns}
        data={pageRows}
        rowKey={(t) => t.id}
        isLoading={isLoading}
        pagination={pagination}
        emptyMessage="Sin tarifas."
        density={TABLE_DENSITY.listado}
        stickyHeader
        mobileCard={(t) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-body font-medium">{rutaCorta(origenDe(t), destinoDe(t))}</p>
                <p className="truncate text-body-sm text-muted-foreground">
                  {t.agente_nombre} · {t.naviera_nombre}
                </p>
              </div>
              <EstadoTarifaCell t={t} />
            </div>
            <div className="flex items-end justify-between gap-2">
              <div className="min-w-0 text-label text-muted-foreground">
                <p className="truncate">{t.tipo_contenedor_nombre}</p>
                <p className="tabular-nums">{formatVigencia(t.vigente_desde, t.vigente_hasta)}</p>
              </div>
              <div className="text-right tabular-nums">
                <TotalTarifaCell t={t} mejorPorGrupo={mejorPorGrupo} />
              </div>
            </div>
            <div className="flex justify-end border-t pt-2">
              <AccionesTarifaCell t={t} deps={deps} />
            </div>
          </div>
        )}
      />

      <DialogRechazarTarifa
        open={!!rechazandoId}
        onOpenChange={(o) => !o && setRechazandoId(null)}
        pending={rechazar.isPending}
        onConfirm={(motivo) => {
          if (!rechazandoId) return;
          rechazar.mutate(
            { id: rechazandoId, motivo },
            { onSuccess: () => setRechazandoId(null) },
          );
        }}
      />
    </Card>
  );
}
