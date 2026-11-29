/**
 * Sección de demoras automáticas dentro del Tab Costos del embarque.
 * Permite calcular y recalcular las demoras tomando los días del timeline.
 * v13.232.0 · Confirmación migrada a `ConfirmActionDialog` (Lote 7d.2).
 */
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Calculator, RefreshCw, AlertTriangle, Trash2 } from "lucide-react";
import { formatCurrency, formatDate } from "@/lib/formatters";
import {
  useRecalcularDemoras,
  useEliminarDemorasAuto,
  useDemorasAutoExistentes,
} from "@/features/embarques/hooks/useDemorasEmbarque";
import type { DemoraDesglose } from "@/features/embarques/types/demoraDesglose";
import { ConfirmActionDialog } from "@/components/shared/dialogs/ConfirmActionDialog";

interface Props {
  embarqueId: string;
  canEdit: boolean;
}

export function SeccionDemorasAuto({ embarqueId, canEdit }: Props) {
  const recalc = useRecalcularDemoras(embarqueId);
  const elim = useEliminarDemorasAuto(embarqueId);
  // P2-4: el estado local se perdía al recargar; la existencia de conceptos
  // `demoras_auto` se deriva de la base para no ofrecer un borrado vacío.
  const existentes = useDemorasAutoExistentes(embarqueId);
  const hayDemorasAuto = (existentes.data ?? 0) > 0;
  const [last, setLast] = useState<DemoraDesglose | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const handleRecalcular = async () => {
    try {
      const res = await recalc.mutateAsync();
      setLast(res);
    } catch {
      // El hook muestra la causa; no presentar un desglose anterior como vigente.
      setLast(null);
    }
  };

  return (
    <Card>
      <CardHeader className="pb-2 flex flex-row items-start justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Calculator className="size-4" /> Demoras automáticas
          </CardTitle>
          <p className="text-body-sm text-muted-foreground mt-1">
            Calcula días excedidos = días en puerto (timeline) − días libres de la naviera, y aplica los tabuladores de costo y venta.
          </p>
        </div>
        {canEdit && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={handleRecalcular} disabled={recalc.isPending}>
              <RefreshCw className={`size-4 mr-2 ${recalc.isPending ? 'animate-spin' : ''}`} />
              Recalcular
            </Button>
            {hayDemorasAuto && (
              <>
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => setConfirmOpen(true)}
                  disabled={elim.isPending}
                >
                  <Trash2 className="size-4 mr-2" /> Eliminar auto
                </Button>
                <ConfirmActionDialog
                  open={confirmOpen}
                  onOpenChange={(open) => { if (!open && !elim.isPending) setConfirmOpen(false); }}
                  title="Eliminar demoras automáticas"
                  variant="destructive"
                  confirmLabel="Eliminar"
                  isPending={elim.isPending}
                  onConfirm={async () => {
                    try {
                      await elim.mutateAsync();
                      setConfirmOpen(false);
                    } catch {
                      // El hook notifica el error; mantenemos el diálogo abierto.
                    }
                  }}
                  description={'Se eliminarán los conceptos de costo y venta marcados como "demoras_auto". Los conceptos manuales no se tocarán.'}
                />
              </>
            )}
          </div>
        )}
      </CardHeader>
      <CardContent>
        {!last && (
          <p className="text-body text-muted-foreground">
            {hayDemorasAuto
              ? <>Este embarque ya tiene <strong>{existentes.data}</strong> concepto(s) de demoras automáticas aplicados. Pulsa <strong>Recalcular</strong> para ver el desglose actualizado.</>
              : <>No hay demoras automáticas aplicadas. Pulsa <strong>Recalcular</strong> para obtener el desglose actual.</>}
          </p>
        )}

        {last?.sin_eventos && (
          <div className="flex items-start gap-2 rounded-md border border-warning/30 bg-warning/10 p-3 text-body">
            <AlertTriangle className="size-4 mt-0.5 text-warning" />
            <div>
              <p className="font-medium text-warning">Faltan eventos en el timeline</p>
              <p className="text-body-sm text-muted-foreground">Captura los eventos de <strong>Descarga</strong> y <strong>Entrega</strong> para poder calcular demoras.</p>
            </div>
          </div>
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
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 text-body">
        <Stat label="Descarga" value={data.fecha_descarga ? formatDate(data.fecha_descarga) : '—'} />
        <Stat label="Devolución" value={data.fecha_devolucion ? formatDate(data.fecha_devolucion) : '—'} />
        <Stat label="Días puerto" value={(data.dias_en_puerto ?? 0).toString()} />
        <Stat label="Días libres" value={(data.dias_libres ?? 0).toString()} />
        <Stat
          label="Excedidos"
          value={excedidos.toString()}
          className={excedidos > 0 ? 'text-destructive font-bold' : ''}
        />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-md border p-3">
          <p className="text-body-sm text-muted-foreground uppercase">Costo total por moneda (naviera)</p>
          {costos.map(([moneda, monto]) => (
            <p key={moneda} className="text-kpi tabular-nums">{formatCurrency(monto, moneda)}</p>
          ))}
        </div>
        <div className="rounded-md border p-3">
          <p className="text-body-sm text-muted-foreground uppercase">Venta total (cliente)</p>
          <p className="text-kpi tabular-nums text-success">{formatCurrency(data.total_venta_usd, 'USD')}</p>
        </div>
      </div>
      {data.contenedores.length > 0 && (
        <div className="text-body-sm text-muted-foreground">
          <Badge variant="outline" className="mr-2">{data.contenedores.length} contenedor(es)</Badge>
          Generados con origen <code className="text-body-sm">demoras_auto</code>; aparecen en las tablas de Venta y Costo de abajo.
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div>
      <p className="text-body-sm text-muted-foreground uppercase">{label}</p>
      <p className={`tabular-nums ${className}`}>{value}</p>
    </div>
  );
}
