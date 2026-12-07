/**
 * Tabla de tarifas marítimas (cuerpo de CosteoTarifas).
 * v13.172.17: migrado a `DataTable` (Fase 4 homologación); preserva
 * aprobación rápida inline y highlight de mejor precio.
 * v13.182.0: columnas extraídas a `_sections/tarifasColumns.tsx` (Wave 2).
 */
import { useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { DataTable } from "@/components/shared/DataTable";
import { DialogRechazarTarifa } from "./DialogRechazarTarifa";
import { useAprobacionTarifa } from "../hooks/useAprobacionTarifa";
import { buildTarifasColumns, type TarifaRow } from "./_sections/tarifasColumns";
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

  const columns = useMemo(
    () => buildTarifasColumns({
      mejorPorGrupo,
      aprobarPending: aprobar.isPending,
      reactivarPending: reactivar.isPending,
      onEditar, onDuplicar, onEliminar,
      onAprobar: (id) => aprobar.mutate({ id }),
      onRechazar: (id) => setRechazandoId(id),
      onReactivar: (id) => reactivar.mutate(id),
    }),
    [mejorPorGrupo, aprobar, reactivar, onEditar, onDuplicar, onEliminar],
  );

  return (
    <Card>
      <DataTable<TarifaRow>
        columns={columns}
        data={pageRows}
        rowKey={(t) => t.id}
        isLoading={isLoading}
        pagination={pagination}
        emptyMessage="Sin tarifas."
        density={TABLE_DENSITY.listado}
        stickyHeader
        scrollClassName="max-h-[70vh]"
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
