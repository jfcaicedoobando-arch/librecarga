import { Button } from "@/components/ui/button";
import { label, type Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";

export function Feedback({ run }: { run: BridgeRun }) {
  const busy = run.isPending;
  return (
    <>
      {run.error && <p role="alert" className="text-destructive">{run.error.message}</p>}
      {busy && <p role="status">Procesando solicitud…</p>}
      {run.data?.count != null && (
        <p role="status">
          Se revisaron {run.data.count} movimientos. Abre cada fila para consultar los importes antes de activar.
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

export function ConnectionSummary({ link, total, canManage, run }: {
  link: NonNullable<Overview["link"]>;
  total: number;
  canManage: boolean;
  run: BridgeRun;
}) {
  const busy = run.isPending;
  const suspension = [link.suspended && "LibreCarga", link.remote_suspended && "LibrePaq"].filter(Boolean).join(" y ");
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
      <div>
        <strong>{link.rfc} · {label(link.state)}</strong>
        <p className="text-sm">Desde {link.cutoff} · {total} eventos</p>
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
            onClick={() => run.mutate({ action: link.state === "active" ? "pause" : "resume" })}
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
