import { Button } from "@/components/ui/button";
import { Hint } from "@/components/shared/Hint";
import { formatCurrency, formatUSD } from "@/lib/formatters";
import { BotonCancelarTarifa } from "./TarifaFormCancelar";
import type { TotalesTarifaPorMoneda } from "./TarifaForm.helpers";

export function TarifaTotalAside({ totales }: { totales: TotalesTarifaPorMoneda }) {
  return (
    <div className="text-right">
      <div className="text-overline">Total comparable</div>
      <div className="text-kpi text-foreground tabular-nums">{formatUSD(totales.usd)}</div>
      {totales.mxn > 0 && (
        <div className="text-body-sm font-medium text-muted-foreground tabular-nums">
          + {formatCurrency(totales.mxn, "MXN")}
        </div>
      )}
    </div>
  );
}

export function TarifaFormFooter({ pendiente, rutasBloqueadas = false, tooltipFaltantes, guardarLabel, onCerrar }: {
  pendiente: boolean;
  valido?: boolean;
  rutasBloqueadas?: boolean;
  tooltipFaltantes?: string;
  guardarLabel: string;
  onCerrar: () => void;
}) {
  return (
    <div className="flex w-full justify-end gap-2">
      <BotonCancelarTarifa disabled={pendiente} onCerrarSinGuarda={onCerrar} />
      <Hint label={pendiente ? "Guardando…" : tooltipFaltantes}>
        <span className="inline-flex" tabIndex={pendiente || rutasBloqueadas ? 0 : undefined}>
          <Button
            type="submit"
            form="tarifa-form"
            disabled={pendiente || rutasBloqueadas}
            aria-busy={pendiente || undefined}
            aria-describedby={tooltipFaltantes ? "tarifa-form-resumen" : undefined}
            loading={pendiente}>
            {guardarLabel}
          </Button>
        </span>
      </Hint>
    </div>
  );
}
