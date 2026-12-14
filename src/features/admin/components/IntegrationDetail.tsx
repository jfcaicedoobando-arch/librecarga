import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { admin } from "../queryKeys";
import { alerts, controlIntegration, loadIntegration, type Command, type Integration } from "../services/integraciones";
import { IntegrationStatus } from "./IntegrationStatus";

const commands = {
  adminSuspend: {
    label: "Suspender envíos",
    confirm: "Confirmar suspensión",
    description: "Se detendrán los próximos envíos. Se conservarán la cola y la vinculación.",
  },
  adminResume: {
    label: "Reanudar envíos",
    confirm: "Confirmar reanudación",
    description: "Se retira la suspensión de LibreCarga. La pausa del cliente y la suspensión de LibrePaq se respetan.",
  },
  adminRetry: {
    label: "Reintentar fallos técnicos",
    confirm: "Confirmar reintento",
    description: "Se devolverán a la cola hasta 20 envíos fallidos. Las propuestas rechazadas o bloqueadas se conservan.",
  },
  adminDiagnose: {
    label: "Ejecutar diagnóstico",
    confirm: "Confirmar diagnóstico",
    description: "Se comprobará la conexión con LibrePaq sin enviar movimientos.",
  },
};

type Pending = { action: Command; revision: number; requestId: string };

function details(item: Integration) {
  return [
    ["Último intento", formatFechaHoraTexto(item.lastAttemptAt)],
    ["Último contacto", formatFechaHoraTexto(item.lastContactAt)],
    ["Última sincronización exitosa", formatFechaHoraTexto(item.lastSuccessAt)],
    ["En cola", item.queued],
    ["Envíos fallidos", item.failed],
    ["Con reintento técnico", item.retryable],
    ["Por aprobar", item.pending],
    ["En revisión", item.blocked],
    ["Rechazadas", item.rejected],
  ];
}

function useControls() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [reason, setReason] = useState("");
  const client = useQueryClient();
  const operation = useMutation({
    mutationFn: controlIntegration,
    retry: false,
    onSettled: async () => {
      setPending(null);
      setReason("");
      await client.invalidateQueries({ queryKey: admin.integrations });
    },
  });
  return { pending, setPending, operation, reason, setReason };
}

type Controls = ReturnType<typeof useControls>;
function Actions({ item, controls }: { item: Integration; controls: Controls }) {
  const { pending, setPending, operation, reason, setReason } = controls;
  const org = item.org;
  const linked = item.state === "active" || item.state === "paused";
  const canRetry = item.state === "active" && !item.suspended && !item.remoteSuspended && item.retryable > 0;
  const busy = operation.isPending;
  const start = (action: Command) => {
    if (busy) return;
    operation.reset();
    setPending({ action, revision: item.revision, requestId: crypto.randomUUID() });
  };
  return (
    <>
      {linked && !pending && (
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} variant="outline" onClick={() => start("adminDiagnose")}>
            Ejecutar diagnóstico
          </Button>
          <Button disabled={busy || !canRetry} variant="outline" onClick={() => start("adminRetry")}>
            Reintentar fallos técnicos
          </Button>
          <Button
            disabled={busy}
            variant={item.suspended ? "default" : "destructive"}
            onClick={() => start(item.suspended ? "adminResume" : "adminSuspend")}
          >
            {item.suspended ? "Reanudar envíos" : "Suspender envíos"}
          </Button>
        </div>
      )}
      {pending && (
        <form
          className="space-y-3 rounded-lg border p-3 text-sm"
          onSubmit={event => {
            event.preventDefault();
            if (busy || pending.revision !== item.revision || reason.trim().length < 5) return;
            operation.mutate({ ...pending, org, reason: reason.trim() });
          }}
        >
          <h3 className="font-semibold">{commands[pending.action].label} · {item.rfc}</h3>
          <p>{commands[pending.action].description}</p>
          <label htmlFor="integration-reason" className="font-medium">Motivo</label>
          <Textarea
            id="integration-reason"
            value={reason}
            disabled={busy}
            onChange={event => setReason(event.target.value)}
            placeholder="Mínimo 5 caracteres. Evita datos fiscales y credenciales."
            minLength={5}
            maxLength={240}
            required
          />
          {pending.revision !== item.revision && <p role="alert">La vinculación cambió. Cancela y revisa el estado.</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" disabled={busy} variant="outline" onClick={() => { setReason(""); setPending(null); }}>
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={busy || pending.revision !== item.revision || reason.trim().length < 5}
            >
              {busy ? "Procesando…" : commands[pending.action].confirm}
            </Button>
          </div>
        </form>
      )}

    </>
  );
}

function Feedback({ operation }: { operation: Controls["operation"] }) {
  const result = operation.data;
  return (
    <>
      {operation.error && <p role="alert">{operation.error.message}</p>}
      {result && (
        <p role="status" className="text-sm">
          {result.retried ? `Envíos devueltos a la cola: ${result.retried}.`
            : result.diagnosis === "OK" ? "Acción registrada. Conexión verificada."
            : result.diagnosis ? "Acción registrada. No se pudo verificar la conexión. " + result.diagnosis
            : "La solicitud ya se había registrado."}
        </p>
      )}

    </>
  );
}

function History({ data }: { data: Awaited<ReturnType<typeof loadIntegration>> }) {
  return (
    <>
      <section className="text-sm">
        <h3 className="font-semibold">Alertas</h3>
        {!data.alerts.length && <p className="text-muted-foreground">Sin alertas registradas.</p>}
        {data.alerts.map(row => (
          <p key={row.openedAt + row.code} className="border-b py-2">
            {alerts[row.code]} · {formatFechaHoraTexto(row.openedAt)} ·{" "}
            {row.resolvedAt ? "Resuelta el " + formatFechaHoraTexto(row.resolvedAt) : "Abierta"}
          </p>
        ))}
      </section>
      <section className="text-sm">
        <h3 className="font-semibold">Bitácora administrativa</h3>
        {!data.history.length && <p className="text-muted-foreground">Sin acciones registradas.</p>}
        {data.history.map(row => (
          <div key={row.at + row.actor} className="space-y-1 break-words border-b py-2">
            <p>{commands[row.action].label} · {formatFechaHoraTexto(row.at)} {row.retried > 0 && `· ${row.retried} envíos`}</p>
            <p>{row.reason}</p>
            <p className="text-xs break-all text-muted-foreground">Responsable · {row.actor}</p>
          </div>
        ))}
      </section>

    </>
  );
}

export function IntegrationDetail({ org, close }: { org: string; close: () => void }) {
  const controls = useControls();
  const busy = controls.operation.isPending;
  const q = useQuery({
    queryKey: admin.integration(org),
    queryFn: () => loadIntegration(org),
    retry: false,
    refetchInterval: 60_000,
  });
  const item = q.data?.item;
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="break-words">{item?.name ?? "Integración con LibrePaq"}</DialogTitle>
          <DialogDescription>LibreCarga y LibrePaq {item && "· " + item.rfc}</DialogDescription>
        </DialogHeader>
        {q.isPending && <p role="status">Consultando la integración…</p>}
        {q.error && (
          <div role="alert">
            <p>{q.error.message}</p>
            <Button variant="outline" onClick={() => void q.refetch()}>Reintentar</Button>
          </div>
        )}
        {q.isSuccess && !item && <p>Esta organización aún no tiene una vinculación con LibrePaq.</p>}
        {item && q.isSuccess && (
          <>
            <IntegrationStatus item={item} />
            {item.errorCode && <p className="text-sm break-all">Último error · {item.errorCode}</p>}
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-muted/50 p-3 text-sm sm:grid-cols-3">
              {details(item).map(([key, value]) => (
                <div key={key}>
                  <dt className="text-muted-foreground">{key}</dt>
                  <dd className="tabular-nums font-medium">{value ?? "Sin datos"}</dd>
                </div>
              ))}
            </dl>
            <Actions item={item} controls={controls} />
            <Feedback operation={controls.operation} />
            <History data={q.data} />
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
