import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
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
      {run.data?.queued && (
        <p role="status">Se solicitó el reproceso. Revisa el nuevo estado en Movimientos y espera el acuse de LibrePaq.</p>
      )}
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

function ManageSync({ link, suspended, run }: {
  link: NonNullable<Overview["link"]>;
  suspended: boolean;
  run: BridgeRun;
}) {
  const resume = () => run.mutate({
    action: "resume", options: { historyMonth: link.history_month ?? null, cutoff: link.cutoff },
  });
  if (link.state === "active") return (
    <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate({ action: "pause" })}>Pausar</Button>
  );
  if (!suspended) return (
    <Button variant="outline" disabled={run.isPending} onClick={resume}>Activar sincronización</Button>
  );
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" disabled={run.isPending}>Revisar activación diferida</Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Activar los envíos al terminar la suspensión?</AlertDialogTitle>
          <AlertDialogDescription>
            Al confirmar, los envíos de <span className="font-mono">{link.rfc}</span> quedarán activos y podrán salir en cuanto se levante la suspensión técnica.
            {" "}{link.history_month
              ? "El lote se limita a " + formatDate(link.history_month, "MMMM yyyy") + "."
              : "Se incluyen los pendientes desde el " + formatDate(link.cutoff) + "."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Conservar pausa</AlertDialogCancel>
          <AlertDialogAction disabled={run.isPending} onClick={resume}>Confirmar activación diferida</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function StatementNotice({ link }: { link: NonNullable<Overview["link"]> }) {
  if (!link.conciliacion_2027 || !["active", "paused"].includes(link.state)) return null;
  const suspended = link.suspended || link.remote_suspended;
  if (!suspended && link.state !== "paused") return null;
  return (
    <p className="mt-2 max-w-prose text-body-sm">
      {suspended
        ? "La entrega de estados bancarios también está suspendida."
        : "Los estados bancarios se comparten durante la pausa. Revisa en Tesorería el acuse de cada versión."}
    </p>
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
        <strong><span className="font-mono">{link.rfc}</span> · {label(link.state)}</strong>
        <p className="text-body-sm tabular-nums">Movimientos desde el {formatDate(link.cutoff)} (inclusive) · {total} {total === 1 ? "evento" : "eventos"}{batchOnly ? " del lote" : ""}</p>
        {link.history_month && (
          <p className="mt-2 text-body-sm font-medium">
            Envíos limitados a {formatDate(link.history_month, "MMMM yyyy")}.
            {" "}Los demás meses quedan en espera.
          </p>
        )}
        {link.state === "paused" && (
          <p className="mt-2 text-body-sm">Envíos contables en pausa. Puedes revisar movimientos y saldos.
            {" "}{canManage ? "Activa la sincronización solo después del cotejo." : "Un administrador puede reanudar los envíos."}
          </p>
        )}
        {link.conciliacion_2027 && link.state === "paused" && (
          <p className="mt-2 max-w-prose text-body-sm">
            Antes de activar, revisa cada apertura bancaria con el despacho. Si la cuenta arrancó después del
            inicio de la integración, el saldo inicial ya incluye los movimientos anteriores al arranque.
          </p>
        )}
        {suspension && (
          <p role="status" className="mt-2 text-body-sm font-medium">
            Envíos suspendidos por {suspension}. Los movimientos en cola se conservan.
            {" "}Solicita al administrador de esa plataforma que revise la suspensión técnica.
          </p>
        )}
        <StatementNotice link={link} />
      </div>
      <div className="flex flex-wrap gap-2">
        {canManage && <ManageSync link={link} suspended={!!suspension} run={run} />}
        <Button disabled={busy || link.state !== "active" || !!suspension} onClick={() => run.mutate({ action: "sync" })}>
          Sincronizar ahora
        </Button>
      </div>
    </div>
  );
}
