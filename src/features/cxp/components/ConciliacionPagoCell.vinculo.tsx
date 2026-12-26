import { useState } from "react";
import { Link } from "react-router";
import { CheckCircle2, Link2Off } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";
import { ToneBadge } from "@/components/shared/ToneBadge";
import { Hint } from "@/components/shared/Hint";
import { estadoAuxiliar } from "@/lib/domain/estadoAuxiliar";
import { formatCurrency, formatFechaDia, formatNumber } from "@/lib/formatters";
import type { VinculoPdfMovimiento } from "@/features/tesoreria";
import type { useConciliacionPagoCellController } from "../hooks/useConciliacionPagoCellController";

export interface MovimientoVinculado {
  id: string;
  fecha: string;
  concepto: string | null;
  referencia: string | null;
  cargo: number | string;
  cuentas_bancarias?: { moneda: string } | null;
  origen?: string | null;
  hash_dedupe?: string | null;
}

interface Props {
  movimiento: MovimientoVinculado;
  disabled?: boolean;
  pilotoBancario?: boolean;
  vinculoPdf?: VinculoPdfMovimiento;
  consultaPdfDisponible?: boolean;
  desvincular: ReturnType<typeof useConciliacionPagoCellController>["desvincular"];
}

function etiquetaApunte(movimiento: MovimientoVinculado, estadoPdf: VinculoPdfMovimiento["estado"] | undefined, sinVinculoPdf: boolean) {
  if (estadoPdf === "vinculado") return { texto: "Vinculado al PDF", tono: "success" } as const;
  if (estadoPdf === "parcial") return { texto: "Vínculo parcial al PDF", tono: "warning" } as const;
  if (sinVinculoPdf) return { texto: "Registrado · sin vínculo al PDF", tono: "info" } as const;
  const texto = estadoAuxiliar({ estado_conciliacion: "Conciliado", origen: movimiento.origen, hash_dedupe: movimiento.hash_dedupe });
  return { texto, tono: texto === "Vinculado al banco" ? "success" : "info" } as const;
}

export function ApuntePagoVinculado({ movimiento, disabled, pilotoBancario, vinculoPdf, consultaPdfDisponible, desvincular }: Props) {
  const [confirmarQuitar, setConfirmarQuitar] = useState(false);
  const automatico = pilotoBancario === true && movimiento.origen === "sistema";
  const puedeQuitar = !disabled && !automatico && !vinculoPdf;
  const { texto, tono } = etiquetaApunte(movimiento, vinculoPdf?.estado, automatico && consultaPdfDisponible === true);
  const monedaBancaria = movimiento.cuentas_bancarias?.moneda;
  const cargo = monedaBancaria
    ? formatCurrency(Number(movimiento.cargo), monedaBancaria)
    : `${formatNumber(Number(movimiento.cargo), { decimals: 2 })} · Moneda bancaria no disponible`;

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ToneBadge tone={tono} size="md" className="whitespace-nowrap">
        <CheckCircle2 className="h-3 w-3" aria-hidden /> {texto}
      </ToneBadge>
      <div className="flex flex-col text-label text-muted-foreground min-w-0">
        <span className="tabular-nums">{formatFechaDia(movimiento.fecha)} · {cargo}</span>
        {movimiento.referencia && <span className="truncate">Ref. <span className="font-mono">{movimiento.referencia}</span></span>}
      </div>
      {vinculoPdf?.href && <Link to={vinculoPdf.href} className="inline-flex min-h-11 items-center rounded-md border px-3 text-body-sm font-medium text-primary hover:bg-muted md:min-h-9">
        Ver evidencia bancaria
      </Link>}
      {puedeQuitar && <>
        <Hint label="Quitar asociación al apunte">
          <Button variant="ghost" size="icon"
            className="min-h-11 min-w-11 md:h-6 md:w-6 md:min-h-0 md:min-w-0 text-muted-foreground hover:text-destructive"
            onClick={() => setConfirmarQuitar(true)} aria-label="Quitar asociación al apunte">
            <Link2Off className="h-3 w-3" aria-hidden />
          </Button>
        </Hint>
        <ConfirmActionDialog open={confirmarQuitar} onOpenChange={setConfirmarQuitar}
          title="Quitar asociación al apunte"
          description="El apunte volverá a Pendiente y el pago seguirá registrado."
          variant="destructive"
          confirmLabel="Quitar asociación"
          isPending={desvincular.isPending}
          onConfirm={() => desvincular.mutate(movimiento.id, { onSuccess: () => setConfirmarQuitar(false) })}
        />
      </>}
    </div>
  );
}
