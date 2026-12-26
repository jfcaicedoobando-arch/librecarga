/**
 * Sub-vistas (mobile card + desktop table) del desglose de conceptos.
 * Extraído de `FacturaConceptosTable` para respetar el límite Power-of-10
 * de 200 líneas por archivo.
 */
import { retencionesConcepto, type RetencionesConcepto } from "../../utils/retencionesConcepto";
import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatNumber } from "@/lib/formatters";
import { Link } from "react-router";
import type { TipoIvaConcepto } from "@/features/facturacion/services/conceptosFacturaCrud";

export interface ConceptoRow extends RetencionesConcepto {
  descripcion?: string;
  concepto?: string;
  cantidad?: number;
  precio_unitario?: number;
  precio?: number;
  importe?: number;
  total?: number;
  tipo_iva?: TipoIvaConcepto | null;
  embarque_id?: string | null;
  embarque_expediente?: string | null;
}

const IVA_CELL_LABEL: Record<TipoIvaConcepto, string> = {
  gravado_16: "16%",
  gravado_8: "8%",
  tasa_0: "0%",
  exento: "Exento",
  no_objeto: "No objeto",
};

export function IvaCell({ tipo }: { tipo: TipoIvaConcepto | null }) {
  // P2-IVA: sin dato suficiente se dice "No disponible" en vez de suponer 16%.
  if (!tipo) return <span className="text-muted-foreground">No disponible</span>;
  const gravado = tipo === "gravado_16" || tipo === "gravado_8";
  const variant: "default" | "secondary" | "outline" =
    gravado ? "default" : tipo === "tasa_0" ? "secondary" : "outline";
  return (
    <Badge variant={variant} aria-label={tipo === "no_objeto" ? "No objeto de impuesto (SAT 01)" : undefined}>
      {IVA_CELL_LABEL[tipo]}
    </Badge>
  );
}

interface ViewProps {
  conceptos: ConceptoRow[];
  moneda: string;
  mostrarEmbarque: boolean;
  inferirTipoIva: (c: ConceptoRow) => TipoIvaConcepto | null;
}

function RetencionesDetalle({ concepto, moneda }: { concepto: ConceptoRow; moneda: string }) {
  const ret = retencionesConcepto(concepto);
  if (!ret.tasaIsr && !ret.tasaIva && !ret.isr && !ret.iva) return null;
  return <div className="mt-1 flex flex-wrap gap-x-3 text-body-sm text-muted-foreground tabular-nums">
    {(ret.tasaIsr > 0 || ret.isr > 0) && <span>Ret. ISR {formatNumber(ret.tasaIsr * 100, { minimumFractionDigits: 0, maximumFractionDigits: 4 })}%: {formatCurrency(-ret.isr, moneda)}</span>}
    {(ret.tasaIva > 0 || ret.iva > 0) && <span>Ret. IVA {formatNumber(ret.tasaIva * 100, { minimumFractionDigits: 0, maximumFractionDigits: 4 })}%: {formatCurrency(-ret.iva, moneda)}</span>}
  </div>;
}

export function ConceptosMobileList({ conceptos, moneda, inferirTipoIva }: ViewProps) {
  return (
    <div className="lg:hidden space-y-2">
      {conceptos.map((c, i) => {
        const descripcion = c.descripcion ?? c.concepto ?? "—";
        const importe = c.importe ?? c.total ?? 0;
        const tipoIva = inferirTipoIva(c);
        return (
          <div key={i} className="rounded-lg border p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-body font-medium">{descripcion}</p>
              <IvaCell tipo={tipoIva} />
            </div>
            <RetencionesDetalle concepto={c} moneda={moneda} />
            {c.embarque_expediente && c.embarque_id && (
              <Link
                to={`/embarques/${c.embarque_id}`}
                className="mt-1 inline-block text-body-sm text-accent hover:underline"
              >
                {c.embarque_expediente}
              </Link>
            )}
            <div className="flex justify-between mt-2 text-body-sm text-muted-foreground">
              <span>Cant: {c.cantidad ?? 1}</span>
              <span className="font-bold text-foreground tabular-nums">
                {formatCurrency(Number(importe), moneda)}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function ConceptosDesktopTable({ conceptos, moneda, mostrarEmbarque, inferirTipoIva }: ViewProps) {
  return (
    <div className="hidden lg:block overflow-x-auto">
      <Table className="min-w-[540px]">
        <TableHeader>
          <TableRow>
            <DetailTableHead>Concepto</DetailTableHead>
            {mostrarEmbarque && <DetailTableHead className="w-32">Embarque</DetailTableHead>}
            <DetailTableHead className="text-right w-20">Cant.</DetailTableHead>
            <DetailTableHead className="text-right w-32">P. Unitario</DetailTableHead>
            <DetailTableHead className="text-center w-24">IVA</DetailTableHead>
            <DetailTableHead className="text-right w-32">Importe</DetailTableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {conceptos.map((c, i) => {
            const descripcion = c.descripcion ?? c.concepto ?? "—";
            const precio = c.precio_unitario ?? c.precio ?? 0;
            const importe = c.importe ?? c.total ?? 0;
            const tipoIva = inferirTipoIva(c);
            return (
              <TableRow key={i}>
                <TableCell>{descripcion}<RetencionesDetalle concepto={c} moneda={moneda} /></TableCell>
                {mostrarEmbarque && (
                  <TableCell className="text-body-sm">
                    {c.embarque_expediente && c.embarque_id ? (
                      <Link
                        to={`/embarques/${c.embarque_id}`}
                        className="text-accent hover:underline"
                      >
                        {c.embarque_expediente}
                      </Link>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                )}
                <TableCell className="text-right tabular-nums">{c.cantidad ?? 1}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCurrency(Number(precio), moneda)}
                </TableCell>
                <TableCell className="text-center"><IvaCell tipo={tipoIva} /></TableCell>
                <TableCell className="text-right tabular-nums font-medium">
                  {formatCurrency(Number(importe), moneda)}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
