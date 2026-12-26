import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { Badge } from "@/components/ui/badge";
import { formatCurrency, formatPercent } from "@/lib/formatters/numbers";
import { tieneGastoSinPresupuesto, etiquetaGastoSinPresupuesto } from "../services/vsRealExcepciones";
import type { FilaVsReal } from "@/features/presupuesto/services";

export function VsRealMobileList({ filas, soloExcesos }: { filas: FilaVsReal[]; soloExcesos: boolean }) {
  if (filas.length === 0) {
    return (
      <EmptyStateInline
        message={soloExcesos
          ? "No hay categorías con más del 110% ni gasto positivo sin presupuesto este mes."
          : "No hay categorías de presupuesto capturadas para este periodo."}
      />
    );
  }
  return (
    <div className="divide-y">
      {filas.map((f) => {
        const sinPresup = f.presupuesto_mxn === 0;
        const exceso = !sinPresup && f.cumplimiento_pct > 110;
        return (
          <div key={f.categoria_id} className="space-y-2 p-3 text-body-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">{f.categoria_nombre}</span>
              <div className="flex items-center gap-1">
                {tieneGastoSinPresupuesto(f) && (
                  <Badge variant="outline" size="sm">{etiquetaGastoSinPresupuesto(f)}</Badge>
                )}
                {exceso && <Badge variant="destructive" size="sm">Excede</Badge>}
              </div>
            </div>
            <dl className="grid grid-cols-2 gap-2 text-label tabular-nums">
              <div><dt className="text-muted-foreground">Presupuesto</dt><dd className="font-medium">{formatCurrency(f.presupuesto_mxn, "MXN")}</dd></div>
              <div><dt className="text-muted-foreground">Real</dt><dd className="font-medium">{formatCurrency(f.real_mxn, "MXN")}</dd></div>
              <div><dt className="text-muted-foreground">Variación</dt><dd className="font-medium">{formatCurrency(f.variacion_mxn, "MXN")}</dd></div>
              <div><dt className="text-muted-foreground">Cumplimiento</dt><dd className="font-medium">{sinPresup ? "—" : formatPercent(f.cumplimiento_pct, 1)}</dd></div>
            </dl>
          </div>
        );
      })}
    </div>
  );
}
