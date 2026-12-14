import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { useNavigate } from "react-router";
import { FileSpreadsheet } from "lucide-react";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { useDialogGenerarProformaController } from "@/features/embarques/hooks";
import { PasoSeleccionConceptos } from "./proforma/PasoSeleccionConceptos";
import { PasoConfirmacionProforma } from "./proforma/PasoConfirmacionProforma";
import { AvisoTcRequerido } from "./proforma/AvisoTcRequerido";
import { ProformaDialogFooter } from "./proforma/ProformaDialogFooter";
import type { Tables } from "@/types/db";
import type { FiltroContenedor } from "@/features/embarques/domain/conceptosPorContenedor";
import { useDestinoEdicionEmbarque } from "../hooks/useNavegacionEdicionEmbarque";
import { usePermissions } from "@/hooks/shared/usePermissions";

type EmbarqueRow = Tables<'embarques'>;

interface Props {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  embarque: EmbarqueRow;
  conceptosPendientes: ConceptoVenta[];
  /** v12.14.0: filtro inicial al abrir (atajo "Por contenedor"). Default 'todos'. */
  initialFiltroContenedor?: FiltroContenedor;
  initialNotas?: string;
  initialConceptoIds?: string[];
}

function getProformaDialogDescription(isSeleccion: boolean, numero?: string): string {
  if (isSeleccion) {
    return "Selecciona los conceptos. El IVA se conserva tal como está clasificado en los datos del embarque.";
  }
  return numero
    ? `Proforma ${numero} creada; descarga pendiente.`
    : "Revisa el resumen final antes de confirmar. Aún no se ha generado nada.";
}

function computeProformaIsDirty(
  creada: boolean,
  notas: string,
  initialNotas: string,
  seleccionadosCount: number,
): boolean {
  if (creada) return false;
  return notas.trim() !== initialNotas.trim() || seleccionadosCount > 0;
}

export function DialogGenerarProforma({ open, onOpenChange, embarque, conceptosPendientes, initialFiltroContenedor = 'todos', initialNotas = '', initialConceptoIds }: Props) {
  const navigate = useNavigate();
  const { canEditCostosEmbarque } = usePermissions();
  const edicion = useDestinoEdicionEmbarque(embarque.id, 3);
  const c = useDialogGenerarProformaController(
    open, embarque, conceptosPendientes, () => onOpenChange(false),
    { initialFiltroContenedor, initialNotas, initialConceptoIds },
  );

  const isSeleccion = c.paso === 'seleccion';
  const isDirty = computeProformaIsDirty(Boolean(c.creada), c.notas, initialNotas, c.seleccionados.size);

  return (
    <FormDialogShell
      open={open}
      onOpenChange={(v) => { if (!c.isPending) onOpenChange(v); }}
      isDirty={isDirty}
      busy={c.isPending}
      icon={FileSpreadsheet}
      title={isSeleccion ? "Generar Proforma" : "Confirmar Proforma"}
      description={getProformaDialogDescription(isSeleccion, c.creada?.proforma.numero)}
      size="3xl"
      stepper={{ step: isSeleccion ? 1 : 2, totalSteps: 2, labels: ["Selección", "Confirmación"] }}
      footer={<ProformaDialogFooter c={c} onClose={() => onOpenChange(false)} />}
    >
      {isSeleccion ? (
        <PasoSeleccionConceptos
          conceptosPendientes={conceptosPendientes}
          conceptosVisibles={c.conceptosVisibles}
          contenedores={c.contenedores}
          filtroContenedor={c.filtroContenedor}
          onFiltroContenedorChange={c.setFiltroContenedor}
          seleccionados={c.seleccionados}
          totales={c.totales}
          tasaIva={c.tasaIva}
          notas={c.notas}
          onToggle={c.toggle}
          onToggleAll={c.toggleAll}
          onNotasChange={c.setNotas}
          pendientesIva={c.pendientesIva}
          canEditConceptos={canEditCostosEmbarque}
          onEditarConceptos={() => {
            onOpenChange(false);
            navigate(edicion.to, { state: edicion.state });
          }}
        />
      ) : (
        <PasoConfirmacionProforma
          conceptosSeleccionados={c.creada?.conceptos ?? c.conceptosSeleccionados}
          totales={c.creada?.totales ?? c.totales}
          tasaIva={c.tasaIva}
          notas={c.creada?.notas ?? c.notas}
          pendientesIva={c.pendientesIva}
          proformaCreada={c.creada?.proforma}
        />
      )}

      {c.tcRequerido && (
        <AvisoTcRequerido
          tcSugerido={c.tcSugerido}
          guardando={c.guardandoTc}
          onGuardarYReintentar={(tc) => void c.handleGuardarTcYReintentar(tc)}
        />
      )}

    </FormDialogShell>
  );
}
