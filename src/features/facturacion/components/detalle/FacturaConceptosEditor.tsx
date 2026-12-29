/**
 * FacturaConceptosEditor — editor CRUD de renglones de un borrador.
 * Sólo visible cuando la factura está en estado `Borrador` y el usuario
 * tiene permiso de edición. Escribe en `conceptos_factura` y dispara el
 * recálculo de subtotal/IVA/total en la factura padre.
 */
import { Plus } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { useFacturaConceptosEditorController } from "@/features/facturacion/hooks/useFacturaConceptosEditorController";
import { useDirtyGuard } from "@/hooks/shared/useDirtyGuard";
import { ConceptoRow, NuevoRow } from "./FacturaConceptosEditorRows";
import type { ConceptoFacturaRow } from "@/features/facturacion/services/conceptosFacturaCrud";
import type { Moneda } from "@/features/facturacion/types";
import { FacturaEstimacionIsrResico } from "./FacturaEstimacionIsrResico";

interface Props {
  facturaId: string;
  organizationId: string;
  clienteId?: string | null;
  moneda: Moneda;
  conceptos: ConceptoFacturaRow[];
}

export function FacturaConceptosEditor({ facturaId, organizationId, clienteId, moneda, conceptos }: Props) {
  const {
    editingId,
    draft,
    setDraft,
    showNew,
    setShowNew,
    startEdit,
    setEditingId,
    busy,
    addMut,
    updateMut,
    deleteMut,
    EMPTY,
  } = useFacturaConceptosEditorController({ facturaId, organizationId, moneda });

  // FE-11: si hay un renglón abierto (nuevo o en edición) sin guardar, avisa
  // antes de salir de la pantalla o cerrar la pestaña.
  const { guardDialog } = useDirtyGuard(showNew || editingId !== null);

  return (
    <section className="lc-section space-y-3 lc-editor">
      {guardDialog}
      <header className="flex flex-wrap gap-y-2 flex-row items-center justify-between">
        <SectionHeading className="[&_h2>span]:whitespace-normal">Editar conceptos del borrador</SectionHeading>
        <Button
          type="button" size="sm" variant="outline"
          onClick={() => { setShowNew(true); setDraft(EMPTY); }}
          disabled={showNew || editingId !== null || busy}
        >
          <Plus className="h-4 w-4 mr-1" /> Agregar
        </Button>
      </header>
      <div className="space-y-2">
        {conceptos.length === 0 && !showNew && (
          <p className="text-body text-muted-foreground py-4 text-center">
            Este borrador aún no tiene conceptos. Agrega al menos uno antes de timbrar.
          </p>
        )}

        {conceptos.map((row) => (
          <ConceptoRow
            key={row.id} row={row} moneda={moneda}
            isEditing={editingId === row.id}
            draft={draft} setDraft={setDraft}
            onStartEdit={() => startEdit(row)}
            onCancelEdit={() => setEditingId(null)}
            onSave={() => updateMut.mutate({ conceptoId: row.id, input: draft })}
            onDelete={() => deleteMut.mutate(row.id)}
            busy={busy || showNew || (editingId !== null && editingId !== row.id)}
          />
        ))}

        {showNew && (
          <NuevoRow
            draft={draft} setDraft={setDraft}
            onCancel={() => { setShowNew(false); setDraft(EMPTY); }}
            onSave={() => addMut.mutate(draft)}
            busy={busy}
          />
        )}
        {(showNew || editingId !== null) && clienteId && draft.tipo_iva
          && draft.cantidad > 0 && draft.precio_unitario >= 0 && (
          <FacturaEstimacionIsrResico
            key={JSON.stringify([organizationId, clienteId, draft.cantidad, draft.precio_unitario, draft.tipo_iva])}
            datos={{
              organizationId, clienteId, cantidad: draft.cantidad,
              precioUnitario: draft.precio_unitario, tipoIva: draft.tipo_iva,
            }}
            moneda={moneda}
          />
        )}
      </div>
    </section>
  );
}
