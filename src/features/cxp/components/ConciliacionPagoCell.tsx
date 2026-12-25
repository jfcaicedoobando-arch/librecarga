/**
 * Celda de conciliación bancaria dentro de la tabla de pagos.
 * Muestra badge del estado (Conciliado / Sin conciliar) y un popover para
 * vincular/desvincular con un movimiento BBVA candidato.
 *
 * v13.190.0 · Ola 2 · Item 3
 */
import { estadoAuxiliar } from "@/lib/domain/estadoAuxiliar";
import { ArrowLeftRight, CheckCircle2, Link2, Link2Off } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatCurrency, formatFechaDia, formatNumber } from "@/lib/formatters";
import { useConciliacionPagoCellController } from "@/features/cxp/hooks/useConciliacionPagoCellController";
import { Hint } from "@/components/shared/Hint";
import { PagoAnticipoBancoCell } from "./PagoAnticipoBancoCell";
import type { OrigenPagoAnticipo } from "../domain/pagoAnticipoOrigen";

interface MovimientoVinculado {
  id: string;
  fecha: string;
  concepto: string | null;
  referencia: string | null;
  cargo: number | string;
  origen?: string | null;
  hash_dedupe?: string | null;
  cuentas_bancarias?: { moneda: string } | null;
}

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
}: Props) {
  const { open, setOpen, candidatos, vincular, desvincular } =
    useConciliacionPagoCellController({
      pagoId, fechaPago, monto, moneda, tipoCambio, cuentaBancariaId, tieneMovimiento: !!movimiento,
    });


  if (movimiento) {
    const estado = estadoAuxiliar({ estado_conciliacion: "Conciliado", origen: movimiento.origen, hash_dedupe: movimiento.hash_dedupe });
    const monedaBancaria = movimiento.cuentas_bancarias?.moneda;
    const cargo = monedaBancaria
      ? formatCurrency(Number(movimiento.cargo), monedaBancaria)
      : `${formatNumber(Number(movimiento.cargo), { decimals: 2 })} · Moneda bancaria no disponible`;
    return (
      <div className="flex items-center gap-2">
        <ToneBadge tone={estado === "Vinculado al banco" ? "success" : "info"} size="md">
          <CheckCircle2 className="h-3 w-3" /> {estado}
        </ToneBadge>

        <div className="flex flex-col text-label text-muted-foreground min-w-0">
          <span className="tabular-nums">{formatFechaDia(movimiento.fecha)} · {cargo}</span>
          {movimiento.referencia && <span className="truncate">Ref: {movimiento.referencia}</span>}
        </div>
        {!disabled && (
          <Hint label="Desvincular movimiento">
            <Button
              variant="ghost" size="icon"
              className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0 text-muted-foreground hover:text-destructive"
              onClick={() => desvincular.mutate(movimiento.id)}
              disabled={desvincular.isPending}
              loading={desvincular.isPending}
              aria-label="Desvincular movimiento"
            >
              {!desvincular.isPending && <Link2Off className="h-3 w-3" />}
            </Button>
          </Hint>
        )}
      </div>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline" size="sm"
          className="h-7 px-2 text-label border-warning/40 text-warning hover:bg-warning/10 hover:text-warning"
          disabled={disabled}
        >
          <Link2 className="h-3 w-3 mr-1" /> Vincular banco
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-96 p-0">
        <div className="p-3 border-b bg-muted/30">
          <p className="text-body-sm font-medium">Movimientos bancarios candidatos</p>
          <p className="text-label text-muted-foreground">
            Tolerancia según la moneda de la cuenta · fecha ±5 días · sólo pendientes
          </p>
        </div>
        <div className="max-h-72 overflow-y-auto">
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
                        <p className="text-label text-muted-foreground">Ref: {m.referencia}</p>
                      )}
                      <p className="text-label text-muted-foreground mt-0.5">
                        Δ {formatCurrency(m.delta_monto, m.moneda_cuenta)} · {m.delta_dias}d
                      </p>
                    </div>
                    <Button
                      size="sm"
                      className="h-7 px-2 text-label"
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
