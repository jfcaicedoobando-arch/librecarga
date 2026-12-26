import { Cable } from "lucide-react";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { FormDialogShell } from "@/components/shared/FormDialogShell";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { useIntegrationControls, useIntegrationDetail } from "../hooks/useAdminIntegrations";
import { alerts, type Command, type Integration, type loadIntegration } from "../services/integraciones";
import { IntegrationStatus } from "./IntegrationStatus";

const commands = {
  adminSuspend: { label: "Suspender envíos", confirm: "Confirmar suspensión", description: "Se detendrán los próximos envíos. Se conservarán la cola y la vinculación." },
  adminResume: { label: "Reanudar envíos", confirm: "Confirmar reanudación", description: "Se retira la suspensión de LibreCarga. La pausa del cliente y la suspensión de LibrePaq se respetan." },
  adminRetry: { label: "Reintentar fallos técnicos", confirm: "Confirmar reintento", description: "Se devolverán a la cola hasta 20 envíos fallidos. Las propuestas rechazadas o bloqueadas se conservan." },
  adminDiagnose: { label: "Ejecutar diagnóstico", confirm: "Confirmar diagnóstico", description: "Se comprobará la conexión con LibrePaq sin enviar movimientos." },
};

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

function commandsFor(item: Integration): Command[] {
  return ["adminDiagnose", "adminRetry", item.suspended ? "adminResume" : "adminSuspend"];
}

type Controls = ReturnType<typeof useIntegrationControls>;
function Actions({ item, controls }: { item: Integration; controls: Controls }) {
  const { pending, setPending, operation, reason, setReason } = controls;
  const org = item.org;
  const linked = item.state === "active" || item.state === "paused";
  const canRetry = item.state === "active" && !item.suspended && !item.remoteSuspended && item.retryable > 0;
  const busy = operation.isPending;
  const canSubmit = !busy && pending?.revision === item.revision && reason.trim().length >= 5;
  const start = (action: Command) => {
    if (busy) return;
    operation.reset();
    setPending({ action, revision: item.revision, requestId: crypto.randomUUID() });
  };
  return (
    <>
      {linked && !pending && (
        <div className="flex flex-wrap gap-2">
          {commandsFor(item).map(action => (
            <Button
              key={action}
              disabled={busy || (action === "adminRetry" && !canRetry)}
              variant={action === "adminSuspend" ? "destructive" : action === "adminResume" ? "default" : "outline"}
              onClick={() => start(action)}
            >
              {commands[action].label}
            </Button>
          ))}
        </div>
      )}
      {pending && (
        <form
          className="space-y-3 border-t pt-4 text-body"
          onSubmit={event => {
            event.preventDefault();
            if (!canSubmit) return;
            operation.mutate({ ...pending, org, reason: reason.trim() });
          }}
        >
          <SectionHeading as="h3" variant="subsection">{commands[pending.action].label} · {item.rfc}</SectionHeading>
          <p>{commands[pending.action].description}</p>
          <Label htmlFor="integration-reason">Motivo</Label>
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
          {pending.revision !== item.revision && (
            <Alert variant="destructive"><AlertDescription>La vinculación cambió. Cancela y revisa el estado.</AlertDescription></Alert>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" disabled={busy} variant="outline" onClick={() => { setReason(""); setPending(null); }}>
              Cancelar
            </Button>
            <Button type="submit" disabled={!canSubmit} loading={busy}>
              {busy ? "Procesando…" : commands[pending.action].confirm}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function Feedback({ operation }: { operation: Controls["operation"] }) {
  if (operation.error) return <Alert variant="destructive"><AlertDescription>{operation.error.message}</AlertDescription></Alert>;
  if (!operation.data) return null;
  const { retried, diagnosis } = operation.data;
  const message = retried ? `Envíos devueltos a la cola: ${retried}.`
    : diagnosis === "OK" ? "Acción registrada. Conexión verificada."
    : diagnosis ? "Acción registrada. No se pudo verificar la conexión. " + diagnosis
    : "La solicitud ya se había registrado.";
  return <Alert variant={diagnosis && diagnosis !== "OK" ? "warning" : "info"}><AlertDescription>{message}</AlertDescription></Alert>;
}

function History({ data }: { data: Awaited<ReturnType<typeof loadIntegration>> }) {
  return (
    <>
      <section className="text-body">
        <SectionHeading as="h3" variant="subsection">Alertas</SectionHeading>
        {!data.alerts.length && <p className="text-muted-foreground">Sin alertas registradas.</p>}
        {data.alerts.map(row => (
          <p key={row.openedAt + row.code} className="border-b py-2">
            {alerts[row.code]} · {formatFechaHoraTexto(row.openedAt)} ·{" "}
            {row.resolvedAt ? "Resuelta el " + formatFechaHoraTexto(row.resolvedAt) : "Abierta"}
          </p>
        ))}
      </section>
      <section className="text-body">
        <SectionHeading as="h3" variant="subsection">Bitácora administrativa</SectionHeading>
        {!data.history.length && <p className="text-muted-foreground">Sin acciones registradas.</p>}
        {data.history.map(row => (
          <div key={row.at + row.actor} className="space-y-1 break-words border-b py-2">
            <p>{commands[row.action].label} · {formatFechaHoraTexto(row.at)} {row.retried > 0 && `· ${row.retried} envíos`}</p>
            <p>{row.reason}</p>
            <p className="text-body-sm break-all text-muted-foreground">Responsable · {row.actor}</p>
          </div>
        ))}
      </section>
    </>
  );
}

export function IntegrationDetail({ org, close }: { org: string; close: () => void }) {
  const controls = useIntegrationControls();
  const busy = controls.operation.isPending;
  const q = useIntegrationDetail(org);
  const item = q.data?.item;
  return (
    <FormDialogShell
      open
      onOpenChange={open => { if (!open && !busy) close(); }}
      busy={busy}
      isDirty={Boolean(controls.pending && controls.reason.trim())}
      icon={Cable}
      title={<span className="break-words">{item?.name ?? "Integración con LibrePaq"}</span>}
      description={`LibreCarga y LibrePaq${item ? " · " + item.rfc : ""}`}
      size="2xl"
      footer={<Button type="button" variant="outline" disabled={busy} onClick={close}>Listo</Button>}
    >
      {q.isPending && (
        <div role="status" className="space-y-3" aria-label="Consultando la integración">
          <Skeleton className="h-6 w-40" />
          <Skeleton className="h-24 w-full" />
        </div>
      )}
      {q.error && (
        <ErrorStateInline
          title="No se pudo consultar la integración"
          message={q.error.message}
          onRetry={() => void q.refetch()}
          retrying={q.isFetching}
        />
      )}
      {q.isSuccess && !item && <p className="text-body-sm text-muted-foreground">Esta organización aún no tiene una vinculación con LibrePaq.</p>}
      {item && q.isSuccess && (
        <>
          <IntegrationStatus item={item} />
          {item.errorCode && <p className="text-body break-all">Último error · {item.errorCode}</p>}
          <dl className="grid grid-cols-2 gap-3 border-b pb-4 text-body sm:grid-cols-3">
            {details(item).map(([key, value]) => (
              <div key={key}><dt className="text-muted-foreground">{key}</dt><dd className="tabular-nums font-medium">{value ?? "Sin datos"}</dd></div>
            ))}
          </dl>
          <Actions item={item} controls={controls} />
          <Feedback operation={controls.operation} />
          <History data={q.data} />
        </>
      )}
    </FormDialogShell>
  );
}
