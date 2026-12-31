import { Ban, CheckCircle2, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { MoneyCell } from "@/components/shared/MoneyCell";
import { formatCurrency, formatDate } from "@/lib/formatters";
import type { LiquidacionRow } from "@/features/comisiones/services";
import type { AccionesLiquidacion } from "@/features/comisiones/domain/aprobacionLiquidacion";

interface Props {
  row: LiquidacionRow;
  vendedoraNombre?: string;
  acciones: AccionesLiquidacion;
  onAprobar: (row: LiquidacionRow) => void;
  onPago: (row: LiquidacionRow) => void;
  onCancelar: (row: LiquidacionRow) => void;
}

export function LiquidacionMobileCard({ row, vendedoraNombre, acciones, onAprobar, onPago, onCancelar }: Props) {
  const mostrarAcciones = acciones.puedeAprobar || acciones.puedePagar || acciones.puedeCancelar;
  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-0.5">
          <div className="font-semibold text-body truncate">
            {vendedoraNombre || "Vendedora sin identificar"}
          </div>
          <div className="font-mono text-body-sm text-muted-foreground">{row.periodo}</div>
        </div>
        <Badge variant="outline" size="sm" className="shrink-0">{acciones.etiqueta}</Badge>
      </div>
      <div className="flex items-end justify-between gap-2">
        <div className="text-label text-muted-foreground space-y-0.5">
          <div>Pago: {row.fecha_pago ? formatDate(row.fecha_pago) : <span className="italic">pendiente</span>}</div>
          {row.referencia && <div className="truncate max-w-[180px]">Ref: {row.referencia}</div>}
        </div>
        <MoneyCell
          label="Total MXN"
          value={formatCurrency(Number(row.total_mxn), "MXN")}
          highlight
          className="text-right"
        />
      </div>
      {mostrarAcciones && (
        <div className="flex flex-wrap gap-2 pt-1 border-t">
          {acciones.puedeAprobar && (
            <Button size="sm" onClick={() => onAprobar(row)}>
              <ShieldCheck className="h-4 w-4 mr-1" /> Aprobar
            </Button>
          )}
          {acciones.puedePagar && (
            <Button size="sm" variant="outline" onClick={() => onPago(row)}>
              <CheckCircle2 className="h-4 w-4 mr-1" /> Registrar pago
            </Button>
          )}
          {acciones.puedeCancelar && (
            <Button size="sm" variant="ghost" onClick={() => onCancelar(row)}>
              <Ban className="h-4 w-4 mr-1" /> Cancelar
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
