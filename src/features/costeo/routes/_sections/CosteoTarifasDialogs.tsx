import { useQueryClient } from "@tanstack/react-query";
import { invalidateTarifasGraph } from "@/features/costeo/hooks/invalidateTarifasGraph";
import { NuevaTarifaMultimodoDialog } from "@/features/costeo/tarifario/multimodo/NuevaTarifaMultimodoDialog";
import { ImportarMultimodoDialog } from "@/features/costeo/tarifario/multimodo/ImportarMultimodoDialog";
import { TarifaForm } from "@/features/costeo/components/TarifaForm";
import { ConfirmDeleteAlert } from "@/features/costeo/components/ConfirmDeleteAlert";
import {
  destinoDe,
  etiquetaRutaCompleta,
  origenDe,
} from "@/features/costeo/utils/puertoLabel";
import type { useCosteoTarifasPageState } from "../useCosteoTarifasPageState";

type EstadoDialogs = Pick<
  ReturnType<typeof useCosteoTarifasPageState>,
  "open" | "setOpen" | "initial" | "editId" | "aEliminar" | "setAEliminar" | "eliminar"
>;

interface Props {
  estado: EstadoDialogs;
  multimodo: boolean;
  onMultimodoChange: (open: boolean) => void;
  importarMm: boolean;
  onImportarMmChange: (open: boolean) => void;
}

export function CosteoTarifasDialogs({
  estado,
  multimodo,
  onMultimodoChange,
  importarMm,
  onImportarMmChange,
}: Props) {
  const qc = useQueryClient();

  return (
    <>
      <TarifaForm
        open={estado.open}
        onOpenChange={estado.setOpen}
        initial={estado.initial}
        tarifaId={estado.editId}
        tituloOverride={estado.editId ? undefined : "Nueva tarifa marítima"}
      />
      <ConfirmDeleteAlert
        open={!!estado.aEliminar}
        onOpenChange={(o) => !o && estado.setAEliminar(null)}
        title="¿Eliminar esta tarifa?"
        description={
          estado.aEliminar
            ? `${etiquetaRutaCompleta(origenDe(estado.aEliminar), destinoDe(estado.aEliminar))} · ${estado.aEliminar.agente_nombre} · ${estado.aEliminar.tipo_contenedor_nombre}. La tarifa se eliminará permanentemente.`
            : "La tarifa se eliminará permanentemente."
        }
        pending={estado.eliminar.isPending}
        onConfirm={() => {
          if (estado.aEliminar) {
            estado.eliminar.mutate(estado.aEliminar.id, { onSuccess: () => estado.setAEliminar(null) });
          }
        }}
      />
      <NuevaTarifaMultimodoDialog open={multimodo} onOpenChange={onMultimodoChange} />
      <ImportarMultimodoDialog
        open={importarMm}
        onOpenChange={onImportarMmChange}
        onDone={() => void invalidateTarifasGraph(qc)}
      />
    </>
  );
}
