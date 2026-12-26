import type { ConceptoVentaFacturacion as ConceptoVenta } from "@/features/embarques/types/embarque";
import { useCallback, useMemo } from "react";
import { Receipt } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTable, defineColumns, type ColumnDef } from "@/components/shared/DataTable";
import { formatCurrency } from "@/lib/formatters";
import { GrupoConceptosContenedor } from "./GrupoConceptosContenedor";
import { ResumenConceptosVentaTotales } from "./ResumenConceptosVentaTotales";
import { FiscalEmbarqueGuardado } from "./FiscalEmbarqueGuardado";
import { EstadoConceptoBadge, type EstadoConcepto } from "./estadoConceptoBadge";
import { agruparPorContenedor } from "@/features/embarques/domain/conceptosPorContenedor";
import type { EmbarqueContenedor } from "@/features/embarques/types/contenedor";
import { TABLE_DENSITY } from "@/components/shared/dataTable/tableTokens";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { resolverTasaConcepto } from "@/lib/financial/financialUtils";
import { TratamientoIvaBadge } from "./TratamientoIvaBadge";
import { tratamientoIvaPendiente } from "@/lib/financial/etiquetaTratamientoFila";

import { esConceptoElegibleProforma } from "@/features/embarques/domain/conceptoElegibleProforma";
import { sumarConceptosVentaPorMoneda } from "./resumenConceptosVenta.helpers";
import { detalleConceptosEnFactura, esEstadoEnFactura } from "./estadoConceptoFactura";


interface Props {
  conceptos: ConceptoVenta[];
  contenedores: EmbarqueContenedor[];
  tasaIva: number;
  canEdit: boolean;
  /** Mapa concepto.id → estado tri-valor calculado por TabFacturacion. */
  estadosConceptos: Map<string, EstadoConcepto>;
  /** v12.14.0: abre el diálogo con filtro fijado a un contenedor concreto. */
  onGenerarProformaContenedor?: (contenedorId: string) => void;
}

export function ResumenConceptosVenta({
  conceptos, contenedores, tasaIva, canEdit, estadosConceptos,
  onGenerarProformaContenedor,
}: Props) {
  const estadoDe = useCallback(
    (id: string): EstadoConcepto => estadosConceptos.get(id) ?? "pendiente",
    [estadosConceptos],
  );
  const conceptosPendientes = useMemo(
    // R179-02: mismo criterio elegible que el modal (pendiente y sin vínculo).
    () => conceptos.filter(c => estadoDe(c.id) === "pendiente" && esConceptoElegibleProforma(c)),
    [conceptos, estadoDe]
  );
  const conceptosEnProforma = useMemo(
    () => conceptos.filter(c => estadoDe(c.id) === "en_proforma"),
    [conceptos, estadoDe]
  );
  const conceptosFacturados = useMemo(
    () => conceptos.filter(c => esEstadoEnFactura(estadoDe(c.id))),
    [conceptos, estadoDe]
  );

  // v12.14.0: si hay ≥2 contenedores reales mostramos vista agrupada
  const contenedoresActivos = useMemo(
    () => contenedores.filter((c) => !c.deleted_at),
    [contenedores],
  );
  const multiContenedor = contenedoresActivos.length >= 2;

  const agrupacion = useMemo(() => {
    if (!multiContenedor) return null;
    return agruparPorContenedor(conceptos, contenedoresActivos.map((c) => c.id));
  }, [conceptos, contenedoresActivos, multiContenedor]);

  const totales = useMemo(() => {
    return {
      pendiente: sumarConceptosVentaPorMoneda(conceptosPendientes, tasaIva),
      enProforma: sumarConceptosVentaPorMoneda(conceptosEnProforma, tasaIva),
      facturado: sumarConceptosVentaPorMoneda(conceptosFacturados, tasaIva),
    };
  }, [conceptosPendientes, conceptosEnProforma, conceptosFacturados, tasaIva]);
  const gruposConIva = useMemo(() => ({
    pendiente: conceptosPendientes.some((c) => resolverTasaConcepto(c, tasaIva) > 0),
    enProforma: conceptosEnProforma.some((c) => resolverTasaConcepto(c, tasaIva) > 0),
    facturado: conceptosFacturados.some((c) => resolverTasaConcepto(c, tasaIva) > 0),
  }), [conceptosPendientes, conceptosEnProforma, conceptosFacturados, tasaIva]);

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2">
          <Receipt className="h-4 w-4" /> Conceptos de Venta
          {multiContenedor && (
            <Badge variant="outline" className="ml-1 text-label">
              {contenedoresActivos.length} contenedores
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        {conceptos.length === 0 ? (
          <EmptyStateInline
            icon={Receipt}
            message="No hay conceptos de venta registrados. Agrega conceptos en la pestaña Costos."
            className="py-8"
          />
        ) : (
          <>
            {multiContenedor && agrupacion ? (
              <>
                {contenedoresActivos.map((cont) => {
                  const items = agrupacion.porContenedor[cont.id] ?? [];
                  if (items.length === 0) return null;
                  const pendientes = items.filter((c) => estadoDe(c.id) === "pendiente" && esConceptoElegibleProforma(c)).length;
                  const numero = cont.numero_contenedor?.trim() || `#${cont.orden}`;
                  return (
                    <GrupoConceptosContenedor
                      key={cont.id}
                      titulo={`Contenedor ${numero}`}
                      subtitulo={cont.tipo_contenedor || undefined}
                      conceptos={items}
                      canEdit={canEdit}
                      pendientesCount={pendientes}
                      estadosConceptos={estadosConceptos}
                      onGenerar={onGenerarProformaContenedor ? () => onGenerarProformaContenedor(cont.id) : null}
                    />
                  );
                })}
                {agrupacion.generales.length > 0 && (
                  <GrupoConceptosContenedor
                    titulo="Cargos generales del BL"
                    subtitulo="Aplican a todo el embarque"
                    conceptos={agrupacion.generales}
                    canEdit={canEdit}
                    pendientesCount={agrupacion.generales.filter((c) => estadoDe(c.id) === "pendiente" && esConceptoElegibleProforma(c)).length}
                    estadosConceptos={estadosConceptos}
                    onGenerar={onGenerarProformaContenedor ? () => onGenerarProformaContenedor("generales") : null}
                  />
                )}
              </>
            ) : (
              <DataTable<ConceptoVenta>
                columns={defineColumns<ConceptoVenta>([
                  {
                    id: "descripcion", header: "Descripción", meta: { className: "font-medium" },
                    cell: ({ row }) => {
                      const c = row.original;
                      return (
                        <>
                          {c.descripcion}
                          <TratamientoIvaBadge concepto={c} />
                        </>
                      );
                    },
                  },
                  { id: "cant", header: "Cantidad", meta: { className: "text-right tabular-nums", headerClassName: "text-right" }, cell: ({ row }) => row.original.cantidad },
                  { id: "pu", header: "P. Unitario", meta: { className: "text-right tabular-nums", headerClassName: "text-right" }, cell: ({ row }) => formatCurrency(Number(row.original.precio_unitario), row.original.moneda) },
                  { id: "total", header: "Subtotal", meta: { className: "text-right font-semibold tabular-nums", headerClassName: "text-right" },
                    cell: ({ row }) => formatCurrency(Number(row.original.cantidad) * Number(row.original.precio_unitario), row.original.moneda) },
                  { id: "moneda", header: "Moneda", cell: ({ row }) => row.original.moneda },
                  {
                    id: "estado", header: "Estado",
                    cell: ({ row }) => <EstadoConceptoBadge estado={estadoDe(row.original.id)} />,
                  },
                ]) as ColumnDef<ConceptoVenta, unknown>[]}
                data={conceptos}
                rowKey={(c) => c.id}
                density={TABLE_DENSITY.embebida}
              />
            )}

            <ResumenConceptosVentaTotales
              ocultarImportes={conceptos.some(c => c.evaluacion_fiscal != null)}
              totales={totales}
              pendientesCount={conceptosPendientes.length}
              enProformaCount={conceptosEnProforma.length}
              facturadosCount={conceptosFacturados.length}
              detalleEnFactura={detalleConceptosEnFactura(conceptosFacturados.map(c => estadoDe(c.id)), true)}
              gruposConIva={gruposConIva}
              ivaPendienteCount={conceptosPendientes.filter(tratamientoIvaPendiente).length}
            />
            {conceptos.some(c => c.evaluacion_fiscal != null) && <FiscalEmbarqueGuardado embarqueId={conceptos[0].embarque_id} revision={JSON.stringify(conceptos)} />}
          </>
        )}
      </CardContent>
    </Card>
  );
}
