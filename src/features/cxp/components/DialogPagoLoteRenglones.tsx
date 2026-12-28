/**
 * Tabla de reparto del pago en lote: zebra, badges de estado, acceso rápido a
 * liquidar el saldo de cada renglón y campo de dinero alineado a la derecha.
 */
import { roundMoney } from "@/lib/financial/financialUtils";
import { Hint } from "@/components/shared/Hint";
import { MoneyInput } from "@/components/shared/MoneyInput";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { LoteRenglonesTable } from "@/components/shared/LoteRenglonesTable";
import { Link } from "react-router";
import type { FacturaLoteCandidata, RenglonLote } from "@/features/cxp/services/pagoProveedorLote";
import { TableCell, TableRow } from "@/components/ui/table";

interface Props {
  facturas: FacturaLoteCandidata[];
  renglones: RenglonLote[];
  moneda: string;
  onMontoChange: (facturaId: string, monto: number) => void;
}

export function DialogPagoLoteRenglones({ facturas, renglones, moneda, onMontoChange }: Props) {
  const montoDe = (id: string) => renglones.find((r) => r.factura_id === id)?.monto ?? 0;

  return (
    <LoteRenglonesTable minWidthClassName="min-w-[620px]" etiquetaSaldoFinal="Saldo previsto">
      {facturas.map((f, i) => {
        const monto = montoDe(f.factura_id);
        const aprobada = f.estado_aprobacion === undefined || f.estado_aprobacion === "aprobada";
        const queda = Math.max(0, roundMoney(f.saldo - monto));
        const liquidada = monto > 0 && queda <= 0.005;
        const parcial = monto > 0 && !liquidada;
        const folio = f.folio_proveedor?.trim();
        const identificador = folio || `Factura ${i + 1} · sin folio proveedor`;
        return (
          <TableRow key={f.factura_id} className={cn("border-t", i % 2 === 1 && "bg-muted/20")}>
            <TableCell className="font-mono text-body-sm">
              <div className="flex flex-wrap items-center gap-1.5">
                {folio ? (
                  <span className="[overflow-wrap:anywhere]">{folio}</span>
                ) : (
                  <Link
                    to={`/compras/facturas/${encodeURIComponent(f.factura_id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Ver ${identificador} en otra pestaña`}
                    className="text-accent underline underline-offset-2"
                  >
                    {identificador}
                  </Link>
                )}
                {!aprobada && (
                  <Hint label="La factura debe estar aprobada antes de aplicarse en un pago en lote.">
                    <span>
                      <Badge variant="warning" size="sm">Requiere aprobación</Badge>
                    </span>
                  </Hint>
                )}
              </div>
            </TableCell>
            <TableCell className="text-body-sm text-muted-foreground whitespace-nowrap">
              {f.fecha_vencimiento ? formatDate(f.fecha_vencimiento) : "—"}
            </TableCell>
            <TableCell className="text-right tabular-nums whitespace-nowrap">
              {formatCurrency(f.saldo, moneda)}
            </TableCell>
            <TableCell>
              <div className="flex items-center justify-end gap-1.5">
                <MoneyInput
                  className="h-9 w-full max-w-[140px] text-right"
                  value={monto === 0 ? null : monto}
                  currency={moneda}
                  disabled={!aprobada}
                  aria-label={`Importe aplicado a ${identificador}`}
                  onChange={(n: number) => onMontoChange(f.factura_id, n)}
                />
                {aprobada && !liquidada && (
                  <Hint label={`Aplicar saldo completo (${formatCurrency(f.saldo, moneda)})`}>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={`Aplicar 100% a ${identificador}`}
                      className="h-8 px-2 text-label"
                      onClick={() => onMontoChange(f.factura_id, roundMoney(f.saldo))}
                    >
                      100%
                    </Button>
                  </Hint>
                )}
              </div>
            </TableCell>
            <TableCell className="text-right">
              <div className="flex flex-wrap items-center justify-end gap-2">
                {liquidada && (
                  <Badge variant="success" size="sm">Quedará liquidada</Badge>
                )}
                {parcial && (
                  <Badge variant="info" size="sm">Pago parcial propuesto</Badge>
                )}
                <span className="tabular-nums text-muted-foreground whitespace-nowrap">
                  {formatCurrency(queda, moneda)}
                </span>
              </div>
            </TableCell>
          </TableRow>
        );
      })}
    </LoteRenglonesTable>
  );
}
