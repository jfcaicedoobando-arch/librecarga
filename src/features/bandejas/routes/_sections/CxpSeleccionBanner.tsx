import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency } from "@/lib/formatters";
import type { CxpRow } from "./cxpPorPagarColumns";

interface Props {
  seleccionadas: CxpRow[];
  loteDisponible: boolean;
  onLimpiar: () => void;
}

/**
 * Banda resumen de selección en /compras/por-pagar. Agrupa totales por moneda
 * documental sin mezclar divisas y explica por qué el pago en lote está inactivo.
 */
export function CxpSeleccionBanner({ seleccionadas, loteDisponible, onLimpiar }: Props) {
  if (seleccionadas.length === 0) return null;

  const porMoneda = new Map<string, number>();
  for (const r of seleccionadas) {
    porMoneda.set(r.moneda, (porMoneda.get(r.moneda) ?? 0) + Number(r.saldo ?? 0));
  }

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/35 px-3 py-2 text-body-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">
          {seleccionadas.length} factura{seleccionadas.length === 1 ? "" : "s"} seleccionada{seleccionadas.length === 1 ? "" : "s"}
        </span>
        {[...porMoneda.entries()].map(([moneda, suma]) => (
          <Badge key={moneda} variant="outline" className="tabular-nums font-semibold">
            {formatCurrency(suma, moneda)}
          </Badge>
        ))}
        {seleccionadas.length >= 2 && !loteDisponible && (
          <span className="text-muted-foreground">
            · Para pago en lote deben ser del mismo proveedor y moneda.
          </span>
        )}
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onLimpiar}>
        <X className="size-3.5 mr-1" aria-hidden />
        Limpiar selección
      </Button>
    </div>
  );
}
