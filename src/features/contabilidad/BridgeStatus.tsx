import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/formatters";
import { label, type Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";

export function Feedback({ run }: { run: BridgeRun }) {
  const busy = run.isPending;
  return (
    <>
      {run.error && <p role="alert" className="text-destructive">{run.error.message}</p>}
      {busy && <p role="status">Procesando solicitud…</p>}
      {run.data?.month && (
        <p role="status">
          Se preparó {formatDate(run.data.month, "MMMM yyyy")} en pausa. Eventos nuevos · {run.data.newEvents}.
          {" "}Pendientes fuera del lote · {run.data.deferred}. Revisa los movimientos antes de activar.
        </p>
      )}
      {run.data?.count != null && (
        <p role="status">
          Se revisaron {run.data.count} movimientos de todos los meses desde la fecha de inicio.
          {" "}Abre cada fila para consultar los importes antes de activar.
        </p>
      )}
      {run.data?.delivered != null && (
        <p role="status">
          {run.data.delivered === 0 && run.data.failed === 0
            ? "Sin envíos nuevos en este intento."
            : `${run.data.delivered} entregados y ${run.data.failed} con incidencias en este intento.`}
          {run.data.outstanding ? (
            <strong className="block text-destructive">
              {run.data.outstanding === 1 ? "Queda 1 envío fallido" : `Quedan ${run.data.outstanding} envíos fallidos`}.
              {" "}Revisa la pestaña Movimientos.
            </strong>
          ) : null}
        </p>
      )}
    </>
  );
}

export function ConnectionSummary({ link, total, batchOnly, canManage, run }: {
  link: NonNullable<Overview["link"]>;
  total: number;
  batchOnly?: boolean;
  canManage: boolean;
  run: BridgeRun;
}) {
  const busy = run.isPending;
  const suspension = [link.suspended && "LibreCarga", link.remote_suspended && "LibrePaq"].filter(Boolean).join(" y ");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div>
        <strong>{link.rfc} · {label(link.state)}</strong>
        <p className="text-sm">Movimientos desde el {link.cutoff} (inclusive) · {total} eventos{batchOnly ? " del lote" : ""}</p>
        {link.history_month && (
          <p className="mt-2 text-sm font-medium">
            Envíos limitados a {formatDate(link.history_month, "MMMM yyyy")}.
            {" "}Los demás meses quedan en espera.
          </p>
        )}
        {suspension && (
          <p role="status" className="mt-2 text-sm font-medium">
            Envíos suspendidos por {suspension}. Los movimientos en cola se conservan.
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {canManage && (
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => run.mutate(link.state === "active" ? { action: "pause" } : {
              action: "resume", options: { historyMonth: link.history_month ?? null, cutoff: link.cutoff },
            })}
          >
            {link.state === "active" ? "Pausar" : "Activar sincronización"}
          </Button>
        )}
        <Button disabled={busy || link.state !== "active" || !!suspension} onClick={() => run.mutate({ action: "sync" })}>
          Sincronizar ahora
        </Button>
      </div>
    </div>
  );
}
