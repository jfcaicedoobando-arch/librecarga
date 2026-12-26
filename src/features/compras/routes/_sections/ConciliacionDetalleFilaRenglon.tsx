/**
 * Fila de renglón + sub-tabla de partidas para el desglose de conciliación
 * por embarque. Separado del componente principal para respetar los límites
 * de tamaño/complejidad.
 */
import { ChevronDown, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatPercent } from "@/lib/formatters";
import type { FacturaVinculada, FilaReconciliacion } from "@/features/embarques/services/reconciliacionCostos";
import { ESTATUS_META, classFromNumber } from "./ConciliacionDetalleHelpers";

import { Table, TableBody, TableCell, TableHeader, TableRow } from "@/components/ui/table";
import { DetailTableHead } from "@/components/shared/DetailTable";
interface Props {
  fila: FilaReconciliacion;
  expandido: boolean;
  onToggle: () => void;
  costosHref: string;
}

/** Motivo por el que la variación no aplica; null si la fila es comparable. */
function motivoVariacionNoDisponible(
  fila: FilaReconciliacion,
  pendienteTc: boolean,
): "N/D" | "Sin factura" | null {
  if (fila.ajuste_presupuestario) return null;
  if (pendienteTc) return "N/D";
  return fila.facturas.some((f) => !f.excluida) ? null : "Sin factura";
}

function valorRealFacturado(fila: FilaReconciliacion): string {
  return fila.ajuste_presupuestario ? "No aplica" : formatCurrency(fila.real_facturado, fila.moneda);
}

function AccesoCostos({ fila, href }: { fila: FilaReconciliacion; href: string }) {
  if (fila.facturas.length > 0 || fila.ajuste_presupuestario) return null;
  return (
    <Button asChild size="sm" variant="ghost" className="h-auto px-2 py-1 text-label">
      <Link to={href}>Abrir costos del embarque</Link>
    </Button>
  );
}

export function FilaRenglon({ fila, expandido, onToggle, costosHref }: Props) {
  const meta = ESTATUS_META[fila.estatus_renglon];
  const tienePartidas = fila.facturas.length > 0;
  const pendienteTc = fila.estatus_renglon === "no_comparable" || (fila.vinculos_excluidos ?? 0) > 0;
  const nd = motivoVariacionNoDisponible(fila, pendienteTc);
  const dCls = nd ? "text-muted-foreground" : classFromNumber(fila.diferencia);
  const pCls = nd ? "text-muted-foreground" : classFromNumber(fila.desviacion_pct);


  return (
    <>
      <TableRow className="border-t hover:bg-muted/30">
        <TableCell className="align-top">
          {tienePartidas ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={onToggle}
              aria-label={`${expandido ? "Ocultar" : "Ver"} partidas de ${fila.concepto}`}
              aria-expanded={expandido}
              className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0 text-muted-foreground hover:text-foreground"
            >
              {expandido
                ? <ChevronDown className="h-3.5 w-3.5" />
                : <ChevronRight className="h-3.5 w-3.5" />}
            </Button>
          ) : null}
        </TableCell>
        <TableCell className="align-top">
          <div className="font-medium">{fila.concepto}</div>
          <div className="text-label text-muted-foreground">{fila.proveedor_nombre || "-"}</div>
          {fila.ajuste_presupuestario && (
            <div className="text-label text-muted-foreground">Ajusta sólo el presupuesto y no agrega importe facturado.</div>
          )}
        </TableCell>
        <TableCell className="text-right tabular-nums align-top">
          {formatCurrency(fila.cotizado, fila.moneda)}
        </TableCell>
        <TableCell className="text-right tabular-nums align-top">
          {valorRealFacturado(fila)}
        </TableCell>
        <TableCell className={`p-2 text-right tabular-nums align-top ${dCls}`}>
          {nd ?? formatCurrency(fila.diferencia, fila.moneda)}
        </TableCell>
        <TableCell className={`p-2 text-right tabular-nums align-top ${pCls}`}>
          {fila.ajuste_presupuestario ? "N/D" : nd ?? formatPercent(fila.desviacion_pct)}
        </TableCell>
        <TableCell className="align-top">
          <Badge variant={meta.variant} className="gap-1 text-label">
            <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
            {meta.label}
          </Badge>
        </TableCell>
        <TableCell className="align-top text-right">
          <AccesoCostos fila={fila} href={costosHref} />
        </TableCell>
      </TableRow>
      {expandido && tienePartidas && (
        <SubTablaPartidas fila={fila} />
      )}
    </>
  );
}

function SubTablaPartidas({ fila }: { fila: FilaReconciliacion }) {
  return (
    <TableRow className="bg-muted/20">
      <TableCell colSpan={8}>
        <div className="overflow-x-auto">
        <Table className="w-full min-w-[540px] text-label">
          <TableHeader className="text-muted-foreground">
            <TableRow>
              <DetailTableHead className="font-normal">Folio</DetailTableHead>
              <DetailTableHead className="font-normal">Fecha</DetailTableHead>
              <DetailTableHead className="font-normal">Descripción</DetailTableHead>
              <DetailTableHead className="text-right font-normal">Monto</DetailTableHead>
              <DetailTableHead className="text-right font-normal">% cot.</DetailTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fila.facturas.map((p) => {
              if (p.excluida) return <PartidaExcluida key={p.proveedor_factura_id + p.folio_proveedor} p={p} />;
              const pct = fila.cotizado > 0 ? (p.monto / fila.cotizado) * 100 : 0;
              return (
                <TableRow key={p.proveedor_factura_id + p.folio_proveedor} className="border-t border-border/50">
                  <FolioFacturaPartida partida={p} />
                  <TableCell>{p.fecha_emision ?? "—"}</TableCell>
                  <TableCell>{p.descripcion ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatCurrency(p.monto, fila.moneda)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatPercent(pct)}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        </div>
      </TableCell>
    </TableRow>
  );
}

/** Factura ligada sin TC: se muestra en su moneda original, nunca como $0. */
function PartidaExcluida({ p }: { p: FacturaVinculada }) {
  return (
    <TableRow className="border-t border-border/50" data-testid="partida-excluida">
      <FolioFacturaPartida partida={p} />
      <TableCell>{p.fecha_emision ?? "—"}</TableCell>
      <TableCell>
        <div>{p.descripcion ?? "—"}</div>
        <div className="text-label text-warning">{p.motivo_exclusion ?? "Pendiente de tipo de cambio"}</div>
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatCurrency(p.monto_original ?? 0, p.moneda ?? "MXN")}
      </TableCell>
      <TableCell className="text-right tabular-nums text-muted-foreground">N/D</TableCell>
    </TableRow>
  );
}

function FolioFacturaPartida({ partida }: { partida: FacturaVinculada }) {
  const folio = partida.folio_proveedor || "sin folio de proveedor";
  return (
    <TableCell className="font-mono">
      <Link to={`/compras/facturas/${encodeURIComponent(partida.proveedor_factura_id)}`} target="_blank" rel="noopener noreferrer"
        aria-label={`Ver factura de proveedor ${folio} en otra pestaña`}
        className="text-accent underline underline-offset-2">
        {folio}
      </Link>
    </TableCell>
  );
}
