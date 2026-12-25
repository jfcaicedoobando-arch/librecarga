import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Button } from "@/components/ui/button";
import { MonthPickerMx } from "@/components/ui/month-picker-mx";
import { calendarMonthBoundsIso } from "@/lib/date/dateOnly";
import { formatDate } from "@/lib/formatters";
import { bridge, type HistoryPreview, label, type Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField } from "./useBridgeView";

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
  const start = calendarMonthBoundsIso(month)?.start;
  return (
    <section className="space-y-4 rounded-lg border p-4">
      <SectionHeading description="Consultar un mes conserva la fecha de inicio, el alcance de los envíos y el estado de la conexión.">
        Históricos y saldos abiertos
      </SectionHeading>
      <div className="block max-w-xs space-y-1 text-body-sm">
        <label htmlFor="librepaq-mes-revisar" className="block font-medium">Mes para revisar</label>
        <MonthPickerMx
          id="librepaq-mes-revisar"
          aria-label="Mes para revisar"
          min={min}
          value={month}
          clearable={false}
          disabled={run.isPending}
          onChange={setMonth}
        />
      </div>
      {!canManage && <p className="text-body-sm text-muted-foreground">
        Puedes consultar el mes. Solicita a un administrador que prepare el lote o cambie la pausa.
      </p>}
      {start && month >= min
        ? <MonthlyPreview key={start} {...props} month={start} />
        : <p role="alert">Selecciona un mes a partir de {formatDate(link.cutoff, "MMMM yyyy")}.</p>}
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
      {preview.isFetching && <p role="status">Consultando movimientos…</p>}
      {preview.error && <p role="alert" className="text-destructive">{preview.error.message} Conservamos el mes elegido. Vuelve a pulsar «Consultar mes».</p>}
      {data && (
        <>
          <PreviewResult data={data} />
          {link.conciliacion_2027 && data.openings > 0 && (
            <p className="rounded-md border border-warning/60 p-3">
              Si hay aperturas bancarias, coteja cada cuenta y moneda con el mayor de LibrePaq al cierre del día anterior al arranque.
              Si el histórico ya cubre el saldo, conserva solo la evidencia. Aclara cualquier diferencia antes de activar.
            </p>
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

function PreviewResult({ data }: { data: HistoryPreview }) {
  const period = formatDate(data.month, "MMMM yyyy");
  if (data.total === 0) return <p role="status">Sin movimientos para preparar en {period}.</p>;
  return (
    <div className="space-y-3">
      <p role="status" className="font-medium">Vista previa de {period} · {data.total} {data.total === 1 ? "movimiento" : "movimientos"}</p>
      <dl className="grid grid-cols-2 gap-3 rounded-md bg-muted p-3 sm:grid-cols-3">
        {[
          ["Sin incidencias", data.ready], ["Por revisar", data.review], ["Bajas", data.cancelled],
          ["Eventos nuevos", data.newEvents], ["En cola", data.queued], ["Sin cambios", data.unchanged],
        ].map(([title, value]) => (
          <div key={title}>
            <dt className="text-muted-foreground">{title}</dt>
            <dd className="text-base font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <p>Aperturas incluidas · {data.openings}. Pendientes fuera del lote · {data.deferred}.</p>
      {data.issues.length > 0 && (
        <div className="rounded-md border border-warning/60 p-3">
          <SectionHeading as="h3" variant="subsection">Motivos de revisión</SectionHeading>
          <ul className="mt-2 space-y-1">
            {data.issues.map(({ issue, total }) => (
              <li key={issue} className="break-words"><strong>{total}</strong> · {issue}</li>
            ))}
          </ul>
        </div>
      )}
      <details>
        <summary className="cursor-pointer font-medium text-primary">Desglose por tipo de movimiento</summary>
        <dl className="mt-2 divide-y">
          {data.kinds.map(({ kind, total }) => (
            <div key={kind} className="flex justify-between gap-3 py-1">
              <dt>{label(kind)}</dt>
              <dd className="tabular-nums">{total}</dd>
            </div>
          ))}
        </dl>
      </details>
      <p className="text-muted-foreground">
        LibrePaq cotejará los documentos y las pólizas existentes al recibir los movimientos.
      </p>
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
