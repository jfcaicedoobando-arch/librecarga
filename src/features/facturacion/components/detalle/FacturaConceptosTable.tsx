/**
 * FacturaConceptosTable — muestra los conceptos de una factura en modo
 * sólo-lectura. Prioridad:
 *   1. Prop `conceptos` (borradores: se leen en vivo de `conceptos_factura`).
 *   2. `snapshot_emision.conceptos` (facturas ya timbradas).
 *   3. Empty state.
 *
 * Cada renglón muestra un badge indicando su régimen de IVA
 * (16% / 0% / Exento). Para facturas timbradas se infiere del snapshot
 * de Facturapi (`product.taxes[].factor` + `rate`).
 *
 * v13.308.16: si se pasan `subtotal / iva / total`, se renderiza un
 * footer con Subtotal · IVA · Total dentro del mismo card, evitando la
 * card separada "Totales" que fragmentaba la lectura.
 */
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Receipt } from "lucide-react";
import type { TipoIvaConcepto } from "@/features/facturacion/services/conceptosFacturaCrud";
import { formatCurrency } from "@/lib/formatters";
import { MoneyCell } from "@/components/shared/MoneyCell";
import {
  ConceptosMobileList,
  ConceptosDesktopTable,
} from "./FacturaConceptosRows";
import { retencionesConcepto } from "../../utils/retencionesConcepto";
import { sumarMontos } from "@/lib/financial/financialUtils";
import { tipoIvaDesdeSnapshot } from "@/features/facturacion/utils/tipoIvaSnapshot";

import { conceptosDeSnapshot, type ConceptoSnapshot } from "@/lib/financial/conceptosSnapshot";

interface Props {
  snapshot: unknown;
  moneda: string;
  /** Conceptos vivos (borrador). Si viene, tiene prioridad sobre el snapshot. */
  conceptos?: Array<{
    descripcion: string;
    cantidad: number;
    precio_unitario: number;
    total: number;
    tasa_ret_isr?: number | null;
    tasa_ret_iva?: number | null;
    monto_ret_isr?: number | null;
    monto_ret_iva?: number | null;
    /** `null` en renglones legacy sin tratamiento capturado (P1 auditoría IVA). */
    tipo_iva?: TipoIvaConcepto | null;
    embarque_id?: string | null;
    embarque_expediente?: string | null;
  }>;
  retIsr?: number;
  retIva?: number;
  subtotal?: number;
  iva?: number;
  total?: number;
}

function inferirTipoIva(c: ConceptoSnapshot): TipoIvaConcepto | null {
  return tipoIvaDesdeSnapshot(c);
}

function TotalesFooter({ subtotal, iva, total, moneda, retIsr, retIva }: { subtotal: number; iva: number; total: number; moneda: string; retIsr: number; retIva: number }) {
  return (
    <div className="border-t pt-4 mt-4">
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <MoneyCell label="Subtotal" value={formatCurrency(subtotal, moneda)} />
        <MoneyCell label="IVA" value={formatCurrency(iva, moneda)} />
        {retIsr > 0 && <MoneyCell label="Retención ISR" value={formatCurrency(-retIsr, moneda)} />}
        {retIva > 0 && <MoneyCell label="Retención IVA" value={formatCurrency(-retIva, moneda)} />}
        <MoneyCell label="Total" value={formatCurrency(total, moneda)} highlight />
      </div>
    </div>
  );
}

export function FacturaConceptosTable({ snapshot, moneda, conceptos: propConceptos, subtotal, iva, total, retIsr, retIva }: Props) {
  const conceptos: ConceptoSnapshot[] = propConceptos && propConceptos.length > 0
    ? propConceptos.map((c) => ({
        descripcion: c.descripcion,
        cantidad: c.cantidad,
        precio_unitario: c.precio_unitario,
        importe: c.total,
        tasa_ret_isr: c.tasa_ret_isr, tasa_ret_iva: c.tasa_ret_iva,
        monto_ret_isr: c.monto_ret_isr, monto_ret_iva: c.monto_ret_iva,
        tipo_iva: c.tipo_iva ?? undefined,
        embarque_id: c.embarque_id ?? null,
        embarque_expediente: c.embarque_expediente ?? null,
      }))
    : conceptosDeSnapshot(snapshot);
  const retenciones = conceptos.map(retencionesConcepto);
  const totalesRet = { retIsr: retIsr ?? sumarMontos(retenciones.map((r) => r.isr)),
    retIva: retIva ?? sumarMontos(retenciones.map((r) => r.iva)) };
  const mostrarEmbarque = conceptos.some((c) => c.embarque_expediente);
  const mostrarTotales = typeof subtotal === "number" && typeof iva === "number" && typeof total === "number";

  if (conceptos.length === 0) {
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Receipt className="h-4 w-4 text-muted-foreground" /> Desglose de conceptos
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground">
            <Receipt className="h-8 w-8 mb-2 opacity-50" />
            <p className="text-body">Esta factura no incluye un desglose detallado.</p>
            <p className="text-body-sm mt-1">Consulta el PDF para más información.</p>
          </div>
          {mostrarTotales && (
            <TotalesFooter {...totalesRet} subtotal={subtotal!} iva={iva!} total={total!} moneda={moneda} />
          )}
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Receipt className="h-4 w-4 text-muted-foreground" /> Desglose de conceptos
        </CardTitle>
      </CardHeader>
      <CardContent>
        <ConceptosMobileList
          conceptos={conceptos}
          moneda={moneda}
          mostrarEmbarque={mostrarEmbarque}
          inferirTipoIva={inferirTipoIva}
        />
        <ConceptosDesktopTable
          conceptos={conceptos}
          moneda={moneda}
          mostrarEmbarque={mostrarEmbarque}
          inferirTipoIva={inferirTipoIva}
        />
        {mostrarTotales && (
          <TotalesFooter {...totalesRet} subtotal={subtotal!} iva={iva!} total={total!} moneda={moneda} />
        )}
      </CardContent>
    </Card>
  );
}
