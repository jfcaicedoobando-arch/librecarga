import { formatoUnitario } from "@/features/cotizacion/domain/formatoUnitario";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead, DetailTableRow } from "@/components/shared/DetailTable";
import { formatCurrency } from "@/lib/formatters";
import { calcularSubtotal, calcularIVA, resolverTasaConcepto } from "@/lib/financial/financialUtils";
import { useTasaIVA } from "@/features/catalogos/hooks";
import { etiquetaTasaIva, tasasEfectivas } from "@/lib/financial/etiquetaTasaIva";
import { notasParaCliente } from "@/lib/domain/notasVisibilidad";
import { importeEfectivoConcepto } from "@/lib/domain/cotizacionDetalle";
import { etiquetaTratamientoFila, tratamientoIvaPendiente } from "@/lib/financial/etiquetaTratamientoFila";
import { Badge } from "@/components/ui/badge";
import type { ConceptoVentaCotizacion } from "@/features/cotizacion/hooks";
import { ConceptosCotizacionMobile } from "./ConceptosCotizacionMobile";

interface Props {
  moneda: "USD" | "MXN";
  conceptos: readonly ConceptoVentaCotizacion[];
  /** Para MXN: subtotal, iva y total pre-calculados */
  subtotal?: number;
  iva?: number;
  total: number;
  /** El detalle general ya muestra el total consolidado por moneda. */
  showTotal?: boolean;
}

export default function TablaConceptosGenerico({ moneda, conceptos, subtotal, iva, total, showTotal = true }: Props) {
  const tasaIva = useTasaIVA();
  // v13.823.341 — la etiqueta y las columnas de IVA salen de las tasas reales
  // de los renglones, no de la tasa global de la organización. Antes el
  // encabezado decía "MXN + IVA" y la columna "IVA (16%)" incluso cuando todos
  // los conceptos estaban a tasa 0% o exentos, contradiciendo el pie de página.
  const hayIva = tasasEfectivas(conceptos, tasaIva).length > 0 || (iva ?? 0) > 0;
  const hayPendientes = conceptos.some(tratamientoIvaPendiente);
  const ivaLabel = `IVA (${etiquetaTasaIva(conceptos, tasaIva)})`;

  if (conceptos.length === 0) return null;

  const esMXN = moneda === "MXN";
  const mostrarDesgloseIva = hayIva;

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Conceptos en {moneda}{hayIva ? " + IVA" : ""}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ConceptosCotizacionMobile conceptos={conceptos} moneda={moneda} tasaIva={tasaIva} />
        <div className="hidden border rounded-md overflow-auto md:block">
          <Table aria-label={`Conceptos de escritorio en ${moneda}`}>
            <TableHeader>
              <TableRow>
                <DetailTableHead>Descripción</DetailTableHead>
                <DetailTableHead>Unidad</DetailTableHead>
                <DetailTableHead className="text-right">Cantidad</DetailTableHead>
                <DetailTableHead className="text-right">Precio Unitario</DetailTableHead>
                {mostrarDesgloseIva && <DetailTableHead className="text-right">Subtotal</DetailTableHead>}
                {mostrarDesgloseIva && <DetailTableHead className="text-right">{ivaLabel}</DetailTableHead>}
                <DetailTableHead className="text-right">Total</DetailTableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {conceptos.map((concepto, indice) => {
                const lineSubtotal = calcularSubtotal(concepto.cantidad, concepto.precio_unitario);
                const tasaFila = resolverTasaConcepto(concepto, tasaIva);
                const lineIva = calcularIVA(lineSubtotal, tasaFila);
                // B-093 / v13.823.347: conceptos legacy sin `total` (o con
                // total 0) usan el mismo importe efectivo que el encabezado y
                // el PDF; antes la fila mostraba "USD 0.00" contra un total >0.
                const lineTotal = esMXN
                  ? lineSubtotal + lineIva
                  : importeEfectivoConcepto(concepto, tasaIva);

                // v13.823.345: la nota del renglón pasa por el filtro de notas
                // internas; si sólo era interna no se renderiza el subrenglón.
                const notaCliente = notasParaCliente(concepto.notas);
                return (
                  // Key estable: `id` cuando existe y, si no, descripción +
                  // índice (descripciones duplicadas generaban keys repetidas).
                  <DetailTableRow key={concepto.id ?? `${concepto.descripcion ?? "concepto"}-${indice}`}>
                    <TableCell>
                      {concepto.descripcion ?? "—"}
                      <div className="mt-1">
                        <Badge variant="neutral" size="sm">
                          IVA: {etiquetaTratamientoFila(concepto)}
                        </Badge>
                      </div>
                      {notaCliente && (
                        <p className="text-body-sm text-muted-foreground mt-0.5">↳ {notaCliente}</p>
                      )}
                    </TableCell>
                    <TableCell>{concepto.unidad_medida || '—'}</TableCell>
                    <TableCell className="text-right tabular-nums">{concepto.cantidad}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatoUnitario(concepto.precio_unitario, moneda)}</TableCell>
                    {mostrarDesgloseIva && <TableCell className="text-right tabular-nums">{formatCurrency(lineSubtotal, moneda)}</TableCell>}
                    {mostrarDesgloseIva && <TableCell className="text-right tabular-nums">{formatCurrency(lineIva, moneda)}</TableCell>}
                    <TableCell className="text-right tabular-nums font-medium">
                      {formatCurrency(lineTotal, moneda)}
                    </TableCell>
                  </DetailTableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-col items-end mt-3 gap-1">
          {/* B-081: el desglose se muestra para cualquier moneda cuyo caller
              pase subtotal/iva (el portal también desglosa el USD con IVA);
              los call-sites internos no pasan desglose USD → no cambian. */}
          {subtotal !== undefined && (
            <span className="text-body tabular-nums">Subtotal {moneda}: {formatCurrency(subtotal, moneda)}</span>
          )}
          {iva !== undefined && hayIva && (
            <span className="text-body tabular-nums">{esMXN ? ivaLabel : "IVA"}: {formatCurrency(iva, moneda)}</span>
          )}
          {iva !== undefined && !hayIva && <AvisoSinIva pendientes={hayPendientes} />}
          <TotalConceptos mostrar={showTotal} moneda={moneda} total={total} />
        </div>
      </CardContent>
    </Card>
  );
}

function TotalConceptos({ mostrar, moneda, total }: { mostrar: boolean; moneda: "USD" | "MXN"; total: number }) {
  if (!mostrar) return null;
  return <p className="text-kpi tabular-nums">Total {moneda}: {formatCurrency(total, moneda)}</p>;
}

function AvisoSinIva({ pendientes }: { pendientes: boolean }) {
  if (pendientes) {
    return (
      <span className="text-body-sm text-warning">
        IVA calculado: 0. Hay conceptos con tratamiento "Por definir": no es un total fiscal definitivo.
      </span>
    );
  }
  return (
    <span className="text-body-sm text-muted-foreground">
      Sin IVA: conceptos a tasa 0%, exentos o no objeto de impuesto (cada renglón indica su
      tratamiento).
    </span>
  );
}
