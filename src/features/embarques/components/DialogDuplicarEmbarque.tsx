/**
 * Diálogo para duplicar un embarque desde la página de detalle.
 *
 * v12.1.0: lógica de estado/validación movida a `useDuplicarEmbarqueDialog`
 * y la fila por copia a `CopiaContenedorRow` para cumplir Power of 10.
 */
import { Plus, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { FormDialogCancelarBoton } from "@/components/shared/FormDialogCancelarBoton";
import { useTiposContenedor } from "@/features/catalogos/hooks";
import { CopiaContenedorRow } from "./duplicarEmbarque/CopiaContenedorRow";
import { useDuplicarEmbarqueDialog } from "@/features/embarques/hooks/useDuplicarEmbarqueDialog";
import { MAX_COPIAS } from "./duplicarEmbarque/types";
import type { EmbarqueRow } from "@/features/embarques/hooks";
import { useStableRowKeys } from "@/hooks/shared";

interface Props {
  embarque: EmbarqueRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export default function DialogDuplicarEmbarque({ embarque, open, onOpenChange }: Props) {
  const { data: tiposContenedor = [] } = useTiposContenedor();
  const {
    copias, isDirty, validationError, isPending,
    handleAgregar, handleQuitar, updateCampo, handleConfirmar,
  } = useDuplicarEmbarqueDialog({ embarque, open, onOpenChange });
  const { getKey, handleUpdate } = useStableRowKeys(copias, updateCampo);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={onOpenChange}
      busy={isPending}
      isDirty={isDirty}
      icon={Copy}
      title={`Duplicar embarque ${embarque.expediente}`}
      description="Cada copia recibe un expediente nuevo y conserva cliente, ruta y conceptos por contenedor. Captura el número del primer contenedor y los totales de la copia. Los demás contenedores quedan por numerar. Los documentos y el BL House pertenecen al expediente original."
      size="3xl"
      footer={
        <>
          <FormDialogCancelarBoton onCancelar={() => onOpenChange(false)} disabled={isPending} />
          <Button onClick={handleConfirmar} loading={isPending}>
            {isPending ? `Duplicando ${copias.length} ${copias.length === 1 ? "copia" : "copias"}…` : "Duplicar"}
          </Button>
        </>
      }
    >
      <fieldset disabled={isPending} className="min-w-0 space-y-3">
        {validationError && (
          <p role="alert" className="text-body-sm text-destructive">{validationError}</p>
        )}
        {copias.map((copia, idx) => (
          <CopiaContenedorRow
            key={getKey(copia)}
            idx={idx}
            copia={copia}
            tiposContenedor={tiposContenedor}
            canRemove={copias.length > 1}
            disabled={isPending}
            onChange={(campo, value) => handleUpdate(idx, campo, value)}
            onRemove={() => handleQuitar(idx)}
          />
        ))}
      </fieldset>

      <Button
        type="button" variant="outline" size="sm"
        onClick={handleAgregar}
        disabled={isPending || copias.length >= MAX_COPIAS}
        className="w-full"
      >
        <Plus className="h-4 w-4 mr-1" />
        Agregar copia ({copias.length}/{MAX_COPIAS})
      </Button>
    </FormDialogShell>
  );
}
