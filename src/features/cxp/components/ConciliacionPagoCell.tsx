/**
 * Celda de conciliación bancaria dentro de la tabla de pagos.
 * Muestra badge del estado (Conciliado / Sin conciliar) y un popover para
 * vincular/desvincular con un movimiento BBVA candidato.
 *
 * v13.190.0 · Ola 2 · Item 3
 */
import { ArrowLeftRight, Link2 } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { Button } from "@/components/ui/button";
import type { VinculoPdfMovimiento } from "@/features/tesoreria";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatCurrency, formatFechaDia } from "@/lib/formatters";
import { useConciliacionPagoCellController } from "@/features/cxp/hooks/useConciliacionPagoCellController";
import { ApuntePagoVinculado, type MovimientoVinculado } from "./ConciliacionPagoCell.vinculo";
import { PagoAnticipoBancoCell } from "./PagoAnticipoBancoCell";
import type { OrigenPagoAnticipo } from "../domain/pagoAnticipoOrigen";

interface Props {
  esAjuste?: boolean;
  pagoId: string;
  fechaPago: string;
  monto: number;
  moneda?: string;
  tipoCambio?: number | null;
  cuentaBancariaId: string | null;
  movimiento: MovimientoVinculado | null;
  disabled?: boolean;
  origenAnticipo?: OrigenPagoAnticipo | null;
  pilotoBancario?: boolean;
  vinculoPdf?: VinculoPdfMovimiento;
  consultaPdfDisponible?: boolean;
}

export function ConciliacionPagoCell({ origenAnticipo, esAjuste, ...props }: Props) {
  // Separar componentes evita instanciar queries o mutaciones para ajustes.
  if (esAjuste) return (
    <div className="text-label text-muted-foreground">
      <ToneBadge tone={props.movimiento ? "warning" : "neutral"} size="md">
        {props.movimiento ? "Vínculo bancario por revisar" : "No aplica"}
      </ToneBadge>
      <p>Ajuste no monetario: no requiere conciliación bancaria.</p>
      {props.movimiento && <p>Existe un vínculo histórico. Requiere revisión; no representa una conciliación válida.</p>}
    </div>
  );
  if (origenAnticipo) return <PagoAnticipoBancoCell origen={origenAnticipo} />;
  return <ConciliacionPagoBancarioCell {...props} />;
}

function ConciliacionPagoBancarioCell({
  pagoId, fechaPago, monto, moneda = "MXN", tipoCambio = null, cuentaBancariaId, movimiento, disabled,
  pilotoBancario, vinculoPdf, consultaPdfDisponible,
}: Props) {
  const { open, setOpen, candidatos, vincular, desvincular } =
    useConciliacionPagoCellController({
      pagoId, fechaPago, monto, moneda, tipoCambio, cuentaBancariaId, tieneMovimiento: !!movimiento,
    });


  if (movimiento) {
    return <ApuntePagoVinculado {...{ movimiento, disabled, pilotoBancario, vinculoPdf, consultaPdfDisponible, desvincular }} />;
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline" size="sm"
          className="min-h-11 md:min-h-0 md:h-7 px-2 text-label border-warning/40 text-warning hover:bg-warning/10 hover:text-warning"
          disabled={disabled}
        >
          <Link2 className="h-3 w-3 mr-1" /> Vincular banco
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[min(24rem,calc(100vw-2rem))] p-0">
        <div className="p-3 border-b bg-muted/30">
          <p className="text-body-sm font-medium">Movimientos bancarios candidatos</p>
          <p className="text-label text-muted-foreground">
            Tolerancia según la moneda de la cuenta · fecha ±5 días · sólo pendientes
          </p>
        </div>
        <div className="max-h-72 overflow-y-auto overscroll-contain">
          {candidatos.isLoading ? (
            <EmptyStateInline loading message="Buscando…" density="compact" />
          ) : (candidatos.data ?? []).length === 0 ? (
            <EmptyStateInline
              icon={ArrowLeftRight}
              message="No hay movimientos que coincidan."
              density="compact"
            />
          ) : (
            <ul className="divide-y">
              {(candidatos.data ?? []).map((m) => (
                <li key={m.id} className="p-3 hover:bg-muted/40 transition-colors">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="text-body-sm font-medium tabular-nums">
                        {formatFechaDia(m.fecha)} · {formatCurrency(m.cargo, m.moneda_cuenta)}
                      </p>
                      {m.concepto && (
                        <p className="text-label text-muted-foreground truncate">{m.concepto}</p>
                      )}
                      {m.referencia && (
                        <p className="text-label text-muted-foreground">Ref: <span className="font-mono">{m.referencia}</span></p>
                      )}
                      <p className="text-label text-muted-foreground mt-0.5">
                        Δ {formatCurrency(m.delta_monto, m.moneda_cuenta)} · {m.delta_dias}d
                      </p>
                    </div>
                    <Button
                      size="sm"
                      className="min-h-11 md:min-h-0 md:h-7 px-2 text-label"
                      onClick={() => vincular.mutate(m.id)}
                      disabled={vincular.isPending}
                      loading={vincular.isPending}
                    >
                      {!vincular.isPending && "Vincular"}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
