import { AlertCircle, CheckCircle2, Info, PauseCircle, RefreshCw } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { formatDate } from "@/lib/formatters";
import { label, type Overview } from "./bridge";
import type { BridgeRun } from "./LibrePaq";

function stateBadgeVariant(state: string): BadgeProps["variant"] {
  if (state === "active") return "success";
  if (state === "paused") return "warning";
  if (state === "connecting") return "info";
  if (state === "revoked") return "destructive";
  return "neutral";
}

export function Feedback({ run }: { run: BridgeRun }) {
  const busy = run.isPending;
  return (
    <div className="space-y-3">
      {run.error && (
        <Alert variant="destructive">
          <AlertCircle className="size-4" aria-hidden />
          <AlertDescription>{run.error.message}</AlertDescription>
        </Alert>
      )}
      {busy && (
        <Alert>
          <Info className="size-4" aria-hidden />
          <AlertDescription role="status">Procesando solicitud…</AlertDescription>
        </Alert>
      )}
      {run.data?.count != null && (
        <Alert>
          <CheckCircle2 className="size-4" aria-hidden />
          <AlertDescription role="status">
            Se revisaron <span className="tabular-nums font-medium">{run.data.count}</span> movimientos. Abre cada fila para consultar los importes antes de activar.
          </AlertDescription>
        </Alert>
      )}
      {run.data?.delivered != null && (
        <Alert variant={run.data.outstanding ? "destructive" : "default"}>
          {run.data.outstanding
            ? <AlertCircle className="size-4" aria-hidden />
            : <CheckCircle2 className="size-4" aria-hidden />}
          <AlertDescription role="status" className="space-y-1">
            <p>
              {run.data.delivered === 0 && run.data.failed === 0
                ? "Sin envíos nuevos en este intento."
                : `${run.data.delivered} entregados y ${run.data.failed} con incidencias en este intento.`}
            </p>
            {run.data.outstanding ? (
              <strong className="block">
                {run.data.outstanding === 1 ? "Queda 1 envío fallido" : `Quedan ${run.data.outstanding} envíos fallidos`}.
                {" "}Revisa la pestaña Movimientos.
              </strong>
            ) : null}
          </AlertDescription>
        </Alert>
      )}
    </div>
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
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-4 p-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="text-body font-semibold font-mono">{link.rfc}</strong>
            <Badge variant={stateBadgeVariant(link.state)}>{label(link.state)}</Badge>
          </div>
          <p className="text-body-sm text-muted-foreground tabular-nums">
            Desde {formatDate(link.cutoff)} · {total} eventos
          </p>
          {suspension && (
            <Alert className="mt-2 border-warning/50">
              <PauseCircle className="size-4 text-warning" aria-hidden />
              <AlertTitle>Envíos suspendidos</AlertTitle>
              <AlertDescription role="status">
                Envíos suspendidos por {suspension}. Los movimientos en cola se conservan.
              </AlertDescription>
            </Alert>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {canManage && (
            <Button
              variant="outline"
              disabled={busy}
              loading={busy}
              onClick={() => run.mutate({ action: link.state === "active" ? "pause" : "resume" })}
            >
              {link.state === "active" ? "Pausar" : "Activar sincronización"}
            </Button>
          )}
          <Button
            disabled={busy || link.state !== "active" || !!suspension}
            loading={busy}
            onClick={() => run.mutate({ action: "sync" })}
          >
            {!busy && <RefreshCw className="mr-2 size-4" aria-hidden />}
            Sincronizar ahora
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
