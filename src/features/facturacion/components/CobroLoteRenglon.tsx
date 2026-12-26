import { errorCobroPuePrevio } from "../domain/pueCobroPrevio";
import { roundMoney } from "@/lib/financial/financialUtils";
/**
 * Fila del reparto del cobro en lote de cliente.
 * Se extrae de `DialogCobroLoteRenglones` para respetar el límite de líneas y
 * concentrar las ayudas visuales (vencimiento, REP, error por renglón).
 */
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { TOLERANCIA_SOBREPAGO } from "@/lib/financial/toleranciaPago";
import { diasHastaFecha } from "@/lib/date/dateOnly";
import { cn } from "@/lib/utils";
import type { FacturaCobroCandidata } from "@/features/facturacion/services/pagoClienteLote";

import { TableCell, TableRow } from "@/components/ui/table";
interface Props {
  factura: FacturaCobroCandidata;
  monto: number;
  moneda: string;
  impar: boolean;
  error?: string;
  requiereRep: boolean;
  onMontoChange: (monto: number) => void;
  onAsignarSaldo: () => void;
}

/** Chip de vencimiento: justifica el orden FIFO del reparto. */
function ChipVencimiento({ iso }: { iso: string | null }) {
  if (!iso) return <span className="text-body-sm text-muted-foreground">Sin fecha</span>;
  const dias = diasHastaFecha(iso);
  const vencida = dias < 0;
  const texto =
    dias === 0 ? "Vence hoy" : vencida ? `Vencida ${Math.abs(dias)} d` : `Vence en ${dias} d`;
  return (
    <div className="leading-tight">
      <p className="text-body-sm text-muted-foreground">{formatDate(iso)}</p>
      <p className={cn("text-label", vencida ? "text-destructive" : "text-muted-foreground")}>
        {texto}
      </p>
    </div>
  );
}

export function CobroLoteRenglon(p: Props) {
  const bloqueoPue = errorCobroPuePrevio(p.factura);
  const queda = Math.max(0, roundMoney(p.factura.saldo - p.monto));
  // BUG-15: tolerancia canónica (medio centavo), igual que DialogRegistrarPago.
  const liquidada = !bloqueoPue && p.monto > 0 && queda <= TOLERANCIA_SOBREPAGO;
  const parcial = p.monto > 0 && !liquidada;

  return (
    <TableRow className={cn("border-t align-top", p.impar && "bg-muted/20", p.error && "bg-destructive/5")}>
      <TableCell>
        <div className="flex items-center gap-1.5">
          <span className="font-mono text-body-sm">{p.factura.numero ?? "—"}</span>
          {p.requiereRep && (
            <Badge variant="outline">Requiere REP</Badge>
          )}
        </div>
      </TableCell>
      <TableCell>
        <ChipVencimiento iso={p.factura.fecha_vencimiento} />
      </TableCell>
      <TableCell className="text-right tabular-nums">
        {formatCurrency(p.factura.saldo, p.moneda)}
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1.5">
          <MoneyInput
            className={cn("h-9 w-full max-w-[140px] text-right", p.error && "border-destructive")}
            disabled={!!bloqueoPue}
            value={p.monto === 0 ? null : p.monto}
            currency={p.moneda}
            aria-label={`Importe aplicado a la factura ${p.factura.numero ?? ""}`}
            aria-invalid={!!p.error}
            onChange={(n: number) => p.onMontoChange(n)}
          />
          <Hint label="Asignar el saldo de esta factura">
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-9 px-2 text-body-sm"
                disabled={!!bloqueoPue}
                onClick={p.onAsignarSaldo}
              >
                Saldo
              </Button>
            </span>
          </Hint>
        </div>
        {bloqueoPue && <p className="mt-1 text-right text-label text-destructive">{bloqueoPue}</p>}
        {p.error && <p className="mt-1 text-right text-label text-destructive">{p.error}</p>}
      </TableCell>
      <TableCell className="text-right">
        <div className="flex items-center justify-end gap-2">
          {liquidada && <Badge variant="outline" className="text-label">Liquidada</Badge>}
          {parcial && <Badge variant="secondary" className="text-label">Parcial</Badge>}
          <span className="tabular-nums text-muted-foreground">
            {formatCurrency(queda, p.moneda)}
          </span>
        </div>
      </TableCell>
    </TableRow>
  );
}
