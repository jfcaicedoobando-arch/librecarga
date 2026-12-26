/**
 * Nota de trazabilidad del tipo de cambio del embarque (v13.553.0).
 *
 * El T/C guardado en el embarque es una foto congelada al capturarlo. Aquí se
 * compara contra el DOF de esa fecha y, si el embarque sigue abierto, se ofrece
 * alinearlo de forma explícita (nunca automática, para no mover utilidades
 * históricas sin dejar rastro).
 */
import { Badge } from "@/components/ui/badge";
import { formatFechaEs, formatPercent, formatTipoCambio } from "@/lib/formatters";
import { usePermissions } from "@/hooks/shared/usePermissions";
import { useEmbarqueTcContexto } from "@/features/embarques/hooks/useTcEmbarqueDof";
import type { EmbarqueTcContexto } from "@/features/embarques/services/tcEmbarqueDof";
import { PnlTcAlinearDialog } from "./PnlTcAlinearDialog";

interface Props {
  embarqueId: string;
  /** T/C que el P&L está usando (viene de la RPC). */
  tcUsd: number;
  tcEur: number;
  monedas: string[];
}

const tc = (valor: number) => (valor > 0 ? formatTipoCambio(valor) : "—");

function coincideConDof(tcActual: number, tcDof: number): boolean {
  return tcActual > 0 && tcDof > 0 && Math.abs(tcActual - tcDof) < 0.00005;
}

/** Etiqueta de estado: ¿coincide exactamente con el DOF, tiene diferencia menor o fue capturado a mano? */
function BadgeDof({ ctx, tcActual }: { ctx: EmbarqueTcContexto; tcActual: number }) {
  const dofUsd = ctx.dof?.usdMxn ?? 0;
  const tcComparado = tcActual > 0 ? tcActual : ctx.tcUsd;
  if (coincideConDof(tcComparado, dofUsd)) {
    return (
      <Badge variant="outline" className="border-success text-success">
        Coincide con el DOF
      </Badge>
    );
  }
  const pct =
    dofUsd > 0 && tcComparado > 0
      ? ((tcComparado - dofUsd) / dofUsd) * 100
      : (ctx.desviacionPct ?? 0);
  const signo = pct > 0 ? "+" : "";
  if (!ctx.fueraDeDof) {
    return (
      <Badge variant="outline" className="border-muted-foreground/40 text-muted-foreground">
        Diferencia menor · {signo}
        {formatPercent(pct, 2)} vs. DOF
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-warning text-warning">
      Capturado a mano · {signo}
      {formatPercent(pct, 2)} vs. DOF
    </Badge>
  );
}

/** Comparación contra el DOF + acción de alineación. */
function ComparativoDof({ ctx, tcActual, puedeAlinear }: { ctx: EmbarqueTcContexto; tcActual: number; puedeAlinear: boolean }) {
  const fechaDof = ctx.dof?.fecha ?? ctx.fechaReferencia;
  return (
    <div className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
      <span>
        DOF del {formatFechaEs(fechaDof)}: <span className="tabular-nums">{formatTipoCambio(ctx.dof?.usdMxn ?? 0)}</span>
      </span>
      <BadgeDof ctx={ctx} tcActual={tcActual} />
      {puedeAlinear && (
        <PnlTcAlinearDialog
          embarqueId={ctx.embarqueId}
          fecha={ctx.fechaReferencia}
          tcActual={ctx.tcUsd}
          tcDof={ctx.dof?.usdMxn ?? 0}
        />
      )}
      {ctx.fueraDeDof && !ctx.editable && (
        <span>El embarque está {ctx.estado?.toLowerCase()}: el T/C ya no puede cambiarse.</span>
      )}
    </div>
  );
}

function AvisoVerificacionTc({ isError }: { isError: boolean }) {
  if (!isError) return null;
  return (
    <p role="alert" className="text-body-sm text-destructive">
      No se pudo verificar el tipo de cambio vigente. Vuelve a cargar el embarque antes de alinearlo.
    </p>
  );
}

function PnlTipoCambioContenido({ embarqueId, tcUsd, tcEur, monedas }: Props) {
  const { data: ctx, isError, isFetching } = useEmbarqueTcContexto(embarqueId);
  const { canEdit } = usePermissions();

  const dofUsd = ctx?.dof?.usdMxn ?? 0;
  const incluyeUsd = monedas.includes("USD");
  const puedeAlinear = Boolean(!isError && !isFetching && incluyeUsd && ctx?.editable && ctx?.fueraDeDof && canEdit && dofUsd > 0);
  const valores = monedas.map((moneda) => {
    if (moneda === "USD") return `USD ${tc(tcUsd)}`;
    if (moneda === "EUR") return `EUR ${tc(tcEur)}`;
    return moneda;
  });

  return (
    <div className="space-y-2">
      <p className="text-body-sm text-muted-foreground">
        Tipos de cambio del embarque: {valores.join(" · ")}
        {ctx ? ` · congelados al capturarlo el ${formatFechaEs(ctx.fechaReferencia)}` : ""}
      </p>
      <AvisoVerificacionTc isError={isError} />
      {incluyeUsd && ctx && dofUsd > 0 && <ComparativoDof ctx={ctx} tcActual={tcUsd} puedeAlinear={puedeAlinear} />}
    </div>
  );
}

export function PnlTipoCambioNota(props: Props) {
  if (props.monedas.length === 0) return null;
  return <PnlTipoCambioContenido {...props} />;
}
