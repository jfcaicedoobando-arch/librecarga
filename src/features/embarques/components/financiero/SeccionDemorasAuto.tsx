/**
 * Sección de demoras automáticas dentro del Tab Costos del embarque.
 * Permite calcular y recalcular las demoras tomando los días del timeline.
 * v13.232.0 · Confirmación migrada a `ConfirmActionDialog` (Lote 7d.2).
 */
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Calculator, RefreshCw, AlertTriangle, Trash2, CheckCircle2 } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/formatters";
import {
  useRecalcularDemoras, useEliminarDemorasAuto, useDemorasAutoExistentes,
} from "@/features/embarques/hooks/useDemorasEmbarque";
import type { DemoraDesglose } from "@/features/embarques/types/demoraDesglose";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";

interface Props { embarqueId: string; canEdit: boolean }
const pl = (n: number, s: string, p: string) => (n === 1 ? s : p);

function DemorasAutoMensaje({ isLoading, isError, isFetching, count, onRetry }: {
  isLoading: boolean; isError: boolean; isFetching: boolean; count: number; onRetry: () => void;
}) {
  if (isLoading) return <p className="text-body text-muted-foreground">Verificando demoras automáticas aplicadas…</p>;
  if (isError) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 text-body text-destructive">
        <span>No se pudo consultar si hay demoras automáticas aplicadas.</span>
        <Button size="sm" variant="outline" onClick={onRetry} disabled={isFetching}>Reintentar</Button>
      </div>
    );
  }
  return (
    <p className="text-body text-muted-foreground">
      {count > 0
        ? <>Este embarque ya tiene <strong>{count}</strong> {pl(count, "concepto", "conceptos")} de demoras automáticas {pl(count, "aplicado", "aplicados")}. Pulsa <strong>Recalcular</strong> para ver el desglose actualizado.</>
        : <>No hay demoras automáticas aplicadas. Pulsa <strong>Recalcular</strong> para obtener el desglose actual.</>}
    </p>
  );
}

export function SeccionDemorasAuto({ embarqueId, canEdit }: Props) {
  const recalc = useRecalcularDemoras(embarqueId);
  const elim = useEliminarDemorasAuto(embarqueId);
  // P2-4: el estado local se perdía al recargar; la existencia de conceptos
  // `demoras_auto` se deriva de la base para no ofrecer un borrado vacío.
  const existentes = useDemorasAutoExistentes(embarqueId);
  const hayDemorasAuto = (existentes.data ?? 0) > 0;
  const busy = recalc.isPending || elim.isPending;
  const [last, setLast] = useState<DemoraDesglose | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleRecalcular = async () => {
    if (busy) return;
    try {
      const res = await recalc.mutateAsync();
      setLast(res);
    } catch {
      setLast(null);
    }
  };

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="flex items-center gap-2">
              <Calculator className="size-4" /> Demoras automáticas
            </CardTitle>
            {hayDemorasAuto && (
              <Badge variant="secondary" className="tabular-nums">
                {existentes.data} {pl(existentes.data ?? 0, "aplicada", "aplicadas")}
              </Badge>
            )}
          </div>
          <p className="mt-1 text-body-sm text-muted-foreground">
            Calcula días excedidos = días en puerto (timeline) − días libres de la naviera, y aplica los tabuladores de costo y venta.
          </p>
        </div>
        {canEdit && (
          <div className="flex flex-wrap gap-2 shrink-0">
            <Button size="sm" variant="outline" onClick={handleRecalcular} disabled={busy} className="min-h-11 md:min-h-9">
              <RefreshCw className={`size-4 mr-2 ${recalc.isPending ? 'animate-spin' : ''}`} />
              Recalcular
            </Button>
            {hayDemorasAuto && (
              <>
                <Button size="sm" variant="ghost"
                  className="min-h-11 md:min-h-9 text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => setConfirmOpen(true)} disabled={busy}>
                  <Trash2 className="size-4 mr-2" /> Eliminar auto
                </Button>
                <ConfirmActionDialog open={confirmOpen}
                  onOpenChange={(open) => { if (!open && !busy) setConfirmOpen(false); }}
                  title="Eliminar demoras automáticas" variant="destructive" confirmLabel="Eliminar" isPending={elim.isPending}
                  onConfirm={async () => {
                    try { await elim.mutateAsync(); setLast(null); setConfirmOpen(false); } catch { /* El hook notifica el error. */ }
                  }}
                  description="Se eliminarán los conceptos de costo y venta generados automáticamente por demoras. Los conceptos manuales no se tocarán." />
              </>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent>
        {!last && (
          <DemorasAutoMensaje
            isLoading={existentes.isLoading} isError={existentes.isError} isFetching={existentes.isFetching}
            count={existentes.data ?? 0} onRetry={() => void existentes.refetch()}
          />
        )}

        {last?.sin_eventos && (
          <Alert variant="warning">
            <AlertTriangle className="size-4" />
            <AlertTitle>Faltan eventos en el timeline</AlertTitle>
            <AlertDescription>
              Captura los eventos de <strong>Descarga</strong> y <strong>Entrega</strong> para poder calcular demoras.
            </AlertDescription>
          </Alert>
        )}
        {last && !last.sin_eventos && <DemorasResumen data={last} />}
      </CardContent>
    </Card>
  );
}

function DemorasResumen({ data }: { data: DemoraDesglose }) {
  const excedidos = data.dias_excedidos ?? 0;
  const costos = Object.entries(data.totales_costo_por_moneda ?? {});
  if (costos.length === 0) costos.push([data.moneda_costo ?? 'USD', data.total_costo_usd]);
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3 text-body sm:grid-cols-3 md:grid-cols-5">
        <Stat label="Descarga" value={data.fecha_descarga ? formatDate(data.fecha_descarga) : '—'} />
        <Stat label="Devolución" value={data.fecha_devolucion ? formatDate(data.fecha_devolucion) : '—'} />
        <Stat label="Días en puerto" value={(data.dias_en_puerto ?? 0).toString()} />
        <Stat label="Días libres" value={(data.dias_libres ?? 0).toString()} />
        <div>
          <p className="text-label font-medium text-muted-foreground">Excedidos</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
            <span className={`font-semibold tabular-nums ${excedidos > 0 ? 'text-destructive' : 'text-success'}`}>
              {excedidos}
            </span>
            <Badge variant={excedidos > 0 ? "destructive" : "success"} className="gap-1">
              {excedidos > 0 ? <AlertTriangle className="size-3" /> : <CheckCircle2 className="size-3" />}
              {excedidos > 0 ? "Con cargo" : "Sin cargo"}
            </Badge>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="rounded-md border bg-muted/20 p-3">
          <p className="text-body-sm font-medium text-muted-foreground">Costo total por moneda (naviera)</p>
          <div className="mt-1 space-y-0.5">
            {costos.map(([moneda, monto]) => (
              <p key={moneda} className="text-kpi tabular-nums">{formatCurrency(monto, moneda)}</p>
            ))}
          </div>
        </div>
        <div className="rounded-md border bg-muted/20 p-3">
          <p className="text-body-sm font-medium text-muted-foreground">Venta total (cliente)</p>
          <p className="mt-1 text-kpi tabular-nums text-success">{formatCurrency(data.total_venta_usd, 'USD')}</p>
        </div>
      </div>
      {data.contenedores.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-body-sm text-muted-foreground">
          <Badge variant="outline" className="tabular-nums">{data.contenedores.length} {data.contenedores.length === 1 ? "contenedor" : "contenedores"}</Badge>
          <span>Aplicados como demoras automáticas en los conceptos de venta y costo del embarque.</span>
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <p className="text-label font-medium text-muted-foreground">{label}</p>
      <p className={`mt-0.5 font-medium tabular-nums ${className}`}>{value}</p>
    </div>
  );
}
