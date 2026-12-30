import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { AlertCircle, AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CardSkeleton } from "@/components/shared/skeletons";
import { useBridgeField } from "./useBridgeView";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { calendarMonthBoundsIso } from "@/lib/date/dateOnly";
import { bridge, type HistoryPreview, type Overview } from "./bridge";
import { PreviewResult } from "./HistoryPreviewResult";
import type { BridgeRun } from "./LibrePaq";
import { formatDate } from "@/lib/formatters";
import { bridgeKeys } from "./queryKeys";
import { BridgeQueryFeedback } from "./BridgeQueryFeedback";

interface Props {
  org: string;
  link: NonNullable<Overview["link"]>;
  canManage: boolean;
  run: BridgeRun;
}

export function HistoryPlanner(props: Props) {
  const { link, canManage, run } = props;
  const min = link.cutoff.slice(0, 7);
  const [month, setMonth] = useBridgeField(
    ["previewMonth", link.company, link.cutoff, link.history_month].join("/"), link.history_month?.slice(0, 7) ?? min,
  );
  const [mesInvalido, setMesInvalido] = useState(false);
  const start = calendarMonthBoundsIso(month)?.start;
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <SectionHeading description="Consultar un mes conserva la fecha de inicio, el alcance de los envíos y el estado de la conexión.">
        Históricos y saldos abiertos
      </SectionHeading>
      <div className="block max-w-xs space-y-1 text-body-sm">
        <Label htmlFor="librepaq-mes-revisar">Mes para revisar</Label>
        <MonthPickerMx
          id="librepaq-mes-revisar"
          aria-label="Mes para revisar"
          calendarMin={min}
          value={month}
          clearable={false}
          disabled={run.isPending}
          onInvalidChange={setMesInvalido}
          onChange={setMonth}
        />
      </div>
      {!canManage && <p className="text-body-sm text-muted-foreground">
        Puedes consultar el mes. Solicita a un administrador que prepare el lote o cambie la pausa.
      </p>}
      {!mesInvalido && start && month >= min
        ? <MonthlyPreview key={start} {...props} month={start} />
        : (
          <Alert variant="destructive">
            <AlertCircle className="size-4" aria-hidden />
            <AlertDescription>Selecciona un mes a partir de {formatDate(link.cutoff, "MMMM yyyy")}.</AlertDescription>
          </Alert>
        )}
      {canManage && link.state === "paused" && (
        <AllMonths key={month} link={link} run={run} />
      )}
    </section>
  );
}

function MonthlyPreview({ org, link, month, run, canManage }: Props & { month: string }) {
  const preview = useQuery({
    queryKey: bridgeKeys.preview(org, link.cutoff, month),
    enabled: false,
    retry: false,
    gcTime: 0,
    queryFn: async () => {
      const result = await bridge<HistoryPreview>(org, "history-preview", { month });
      if (result.cutoff !== link.cutoff || result.month !== month) {
        throw new Error("Cambió el periodo. Actualiza la vinculación.");
      }
      return result;
    },
  });
  const data = preview.isFetchedAfterMount && !preview.isFetching && !preview.error ? preview.data : undefined;
  return (
    <div className="space-y-3 text-body-sm">
      <Button
        variant="outline"
        disabled={run.isPending}
        loading={preview.isFetching}
        onClick={() => void preview.refetch()}
      >
        {data ? "Actualizar vista previa" : "Consultar mes"}
      </Button>
      {preview.isFetching && (
        <div className="space-y-2">
          <p role="status" className="text-body-sm text-muted-foreground">Consultando movimientos…</p>
          <CardSkeleton lines={3} showHeader={false} />
        </div>
      )}
      {preview.error && (
        <BridgeQueryFeedback
          error={preview.error}
          message={`${preview.error.message} Conservamos el mes elegido. Vuelve a pulsar «Consultar mes».`}
          onRetry={() => void preview.refetch()}
          retrying={preview.isFetching}
        />
      )}
      {data && (
        <>
          <PreviewResult data={data} />
          {link.conciliacion_2027 && data.openings > 0 && (
            <Alert variant="warning">
              <AlertTriangle className="size-4" aria-hidden />
              <AlertDescription>
                Si hay aperturas bancarias, coteja cada cuenta y moneda con el mayor de LibrePaq al cierre del día anterior al arranque.
                Si el histórico ya cubre el saldo, conserva solo la evidencia. Aclara cualquier diferencia antes de activar.
              </AlertDescription>
            </Alert>
          )}
          {canManage && link.state === "active" && <p>Pausa la sincronización para cambiar los meses de envío.</p>}
          {canManage && link.state === "paused" && data.total > 0 && (
            <>
              <p>
                Al preparar este lote, solo se podrá enviar el mes elegido. La conexión seguirá en pausa.
              </p>
              <Button
                disabled={run.isPending}
                onClick={() => run.mutate({
                  action: "seed-month",
                  options: { month, historyMonth: link.history_month ?? null, cutoff: link.cutoff },
                })}
              >
                Preparar solo {formatDate(month, "MMMM yyyy")}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function AllMonths({ link, run }: Pick<Props, "link" | "run">) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="space-y-2 border-t pt-4">
      {confirm
        ? (
          <>
            <p className="text-body-sm">
              Se prepararán todos los meses desde el {formatDate(link.cutoff)} y los saldos abiertos anteriores.
              {" "}Al activar, se enviarán todos los pendientes sin límite mensual. La conexión seguirá en pausa por ahora.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={run.isPending}
                onClick={() => run.mutate({
                  action: "seed", options: { historyMonth: link.history_month ?? null, cutoff: link.cutoff },
                })}
              >
                Confirmar todos los meses
              </Button>
              <Button variant="ghost" disabled={run.isPending} onClick={() => setConfirm(false)}>Cancelar</Button>
            </div>
          </>
        )
        : (
          <Button variant="outline" className="h-auto whitespace-normal" disabled={run.isPending} onClick={() => setConfirm(true)}>
            {link.history_month ? "Quitar límite y preparar todos los meses" : "Preparar históricos de todos los meses"}
          </Button>
        )}
    </div>
  );
}
