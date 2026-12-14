import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import { FiltroContenedorChips } from "./FiltroContenedorChips";
import {
  ConceptoRow, TotalesProformaBox, ProformaFooterFields,
} from "./PasoSeleccionConceptos.parts";
import { buildContenedorLabelMap } from "./PasoSeleccionConceptos.helpers";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ivaDeFila, etiquetaIvaFilas } from "@/features/embarques/domain/ivaConceptoVenta";
import { ListFilter, TriangleAlert } from "lucide-react";
import type { FiltroContenedor } from "@/features/embarques/domain/conceptosPorContenedor";
import type { Tables } from "@/types/db";

type EmbarqueContenedor = Tables<"embarque_contenedores">;

export interface TotalesProforma {
  subtotal_usd: number;
  iva_usd: number;
  total_usd: number;
  subtotal_mxn: number;
  iva_mxn: number;
  total_mxn: number;
}

interface Props {
  conceptosPendientes: ConceptoVenta[];
  conceptosVisibles: ConceptoVenta[];
  contenedores: EmbarqueContenedor[];
  filtroContenedor: FiltroContenedor;
  onFiltroContenedorChange: (v: FiltroContenedor) => void;
  seleccionados: Set<string>;
  totales: TotalesProforma;
  tasaIva: number;
  notas: string;
  onToggle: (id: string) => void;
  onToggleAll: () => void;
  onNotasChange: (v: string) => void;
  pendientesIva: ConceptoVenta[];
  onEditarConceptos: () => void;
  canEditConceptos?: boolean;
}

export function PasoSeleccionConceptos({
  conceptosPendientes, conceptosVisibles, contenedores,
  filtroContenedor, onFiltroContenedorChange,
  seleccionados, totales, tasaIva,
  notas,
  onToggle, onToggleAll, onNotasChange,
  pendientesIva, onEditarConceptos, canEditConceptos = true,
}: Props) {

  const visiblesIds = conceptosVisibles.map((c) => c.id);
  const seleccionadosVisibles = visiblesIds.filter((id) => seleccionados.has(id)).length;
  const allSelected = visiblesIds.length > 0 && seleccionadosVisibles === visiblesIds.length;
  const contenedorNumeroById = buildContenedorLabelMap(contenedores);

  return (
    <div className="space-y-4">
      {pendientesIva.length > 0 && (
        <Alert variant="warning" data-testid="proforma-iva-pendiente">
          <TriangleAlert className="size-4" />
          <AlertTitle>Confirma el IVA antes de generar la proforma</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>{pendientesIva.length === 1 ? "Un concepto seleccionado aún tiene" : `${pendientesIva.length} conceptos seleccionados aún tienen`} tratamiento fiscal “Por confirmar”. No se asumirá “Sin IVA”. {canEditConceptos ? "Define el tratamiento en los conceptos de venta del embarque." : "Solicita a Operaciones/Admin o Ventas definir el tratamiento fiscal en los conceptos de venta del embarque."}</p>
            {canEditConceptos && (
              <Button type="button" size="sm" variant="outline" onClick={onEditarConceptos}>Editar conceptos de venta</Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      <FiltroContenedorChips
        contenedores={contenedores}
        value={filtroContenedor}
        onChange={onFiltroContenedorChange}
      />
      <div className="border rounded-md">
        <div className="flex items-center justify-between p-3 bg-muted/50 border-b">
          <div className="flex items-center gap-2">
            <Checkbox checked={allSelected} onCheckedChange={onToggleAll} id="all" />
            <Label htmlFor="all" className="text-body font-medium cursor-pointer">
              Seleccionar todos ({seleccionadosVisibles}/{conceptosVisibles.length})
              {filtroContenedor !== 'todos' && (
                <span className="text-muted-foreground font-normal ml-1">
                  · {conceptosPendientes.length} totales
                </span>
              )}
            </Label>
          </div>
          <span className="text-body-sm text-muted-foreground">IVA por concepto</span>
        </div>
        <div className="divide-y max-h-[300px] overflow-y-auto">
          {conceptosVisibles.map((c) => {
            const isSelected = seleccionados.has(c.id);
            // Fix v12.94.2: caer al `aplica_iva` real del concepto si el state aún no
            // se inicializó, para evitar ventana donde el switch muestra OFF pese a
            // que el concepto sí lleva IVA.
            // R179-01: el fallback ya NO fuerza IVA por moneda; refleja el
            // tratamiento fiscal guardado de la fila (igual que el RPC/PDF).
            const ivaActivo = ivaDeFila(c);
            const contLabel = c.contenedor_id ? contenedorNumeroById.get(c.contenedor_id) ?? null : null;
            return (
              <ConceptoRow
                key={c.id}
                c={c}
                isSelected={isSelected}
                ivaActivo={ivaActivo}
                contLabel={contLabel}
                showGeneralBadge={!c.contenedor_id && contenedores.length >= 2}
                onToggle={onToggle}
              />
            );
          })}
          {conceptosVisibles.length === 0 && (
            <EmptyStateInline icon={ListFilter} message="No hay conceptos en este filtro." className="py-6" />
          )}
        </div>
      </div>

      <TotalesProformaBox
        totales={totales}
        tasaIva={tasaIva}
        etiquetaIvaMxn={etiquetaIvaFilas(
          conceptosVisibles.filter((c) => c.moneda === "MXN" && seleccionados.has(c.id)),
          tasaIva,
        )}
        seleccionadosVisibles={seleccionadosVisibles}
      />

      <ProformaFooterFields
        notas={notas}
        onNotasChange={onNotasChange}
      />
      <p className="text-body-sm text-muted-foreground">
        El IVA refleja el tratamiento guardado de cada concepto, en cualquier moneda.
        Para cambiarlo, edita los conceptos de venta del embarque antes de generar.
      </p>

    </div>
  );
}
