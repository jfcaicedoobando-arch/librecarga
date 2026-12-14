import { formatFechaHoraTexto } from "@/lib/formatters";
import { bridgeKeys } from "./queryKeys";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { BridgeError, Navigation } from "./BridgeNavigation";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { bridge, type BridgeAction, label, type Overview, requiresConnection } from "./bridge";
import { Reconciliation } from "./Reconciliation";
import { Settings } from "./Settings";
import { Equivalences, Movements } from "./BridgePanels";

export default function LibrePaq() {
  useDocumentTitle("Contabilidad · LibrePaq");
  const { organizationId } = useOrgActiva();
  return (
    <PageContainer>
      <PageHeader
        title="Contabilidad · LibrePaq"
        description="Sincronización de documentos, pagos y saldos para revisión contable."
      />
      {organizationId
        ? <CompanyBridge key={organizationId} org={organizationId} />
        : <p>Selecciona una organización.</p>}
    </PageContainer>
  );
}

function useBridgePages() {
  const [movementPage, setMovementPage] = useState(0);
  const [historyPage, setHistoryPage] = useState(0);
  const [tab, setTab] = useState("Configuración");
  const history = tab === "Historial";
  const page = history ? historyPage : movementPage;
  const setPage = history ? setHistoryPage : setMovementPage;
  const pages = { page: tab === "Movimientos" ? movementPage : 0, historyPage: history ? historyPage : 0 };
  const reset = () => {
    setMovementPage(0);
    setHistoryPage(0);
  };
  return { tab, setTab, page, setPage, pages, reset };
}

type BridgeRequest = { action: BridgeAction; options?: Record<string, unknown> };
type BridgeResponse = { count?: number; delivered?: number; failed?: number; outstanding?: number };
export type BridgeRun = Pick<UseMutationResult<BridgeResponse, Error, BridgeRequest>, "mutate" | "isPending" | "error" | "data">;

function CompanyBridge({ org }: { org: string }) {
  const { tab, setTab, page, setPage, pages, reset } = useBridgePages();
  const queries = useQueryClient();
  const overview = useQuery({
    queryKey: bridgeKeys.status(org, pages.page, pages.historyPage),
    queryFn: () => bridge<Overview>(org, "status", pages),
    refetchInterval: 60_000,
    retry: false,
  });
  const run = useMutation({
    mutationFn: ({ action, options }: BridgeRequest) => bridge<BridgeResponse>(org, action, options),
    onSuccess: async (_, variables) => {
      reset();
      if (variables.action === "seed") setTab("Movimientos");
      await queries.invalidateQueries({ queryKey: bridgeKeys.all(org) });
    },
    // La sincronización puede guardar una revocación antes de devolver un 409.
    // Releer el estado sin asumir que una falla transitoria rompió el vínculo.
    onError: () => queries.invalidateQueries({ queryKey: bridgeKeys.status(org, pages.page, pages.historyPage) }),
  });
  const result = overview.data;
  if (overview.error) {
    return (
      <BridgeError
        tab={tab}
        setTab={setTab}
        data={result}
        error={overview.error}
        retry={() => void overview.refetch()}
        first={() => setPage(0)}
        page={page}
      />
    );
  }
  if (!result) return <p role="status">Consultando vinculación…</p>;
  const link = result.link;
  const connected = link && ["paused", "active"].includes(link.state);
  const visibleTab = !connected && requiresConnection(tab) ? "Configuración" : tab;
  const busy = run.isPending;
  const total = tab === "Historial" ? result.historyTotal : result.total;
  return (
    <div className="space-y-4">
      {connected && (
        <ConnectionSummary link={link} total={result.total} canManage={result.canManage} run={run} />
      )}
      <Feedback run={run} />
      <Tabs value={visibleTab} onValueChange={setTab}>
        <Navigation connected={!!connected} />
        <TabsContent value="Configuración" className="max-w-xl space-y-4 pt-4">
          <Settings key={link?.state} result={result} busy={busy} run={run} />
        </TabsContent>
        <TabsContent value="Equivalencias">
          <Equivalences org={org} />
        </TabsContent>
        <TabsContent value="Movimientos">
          <Movements
            org={org}
            events={result.events}
            busy={busy || !connected}
            retry={(id) => run.mutate({ action: "retry", options: { id } })}
          />
        </TabsContent>
        <TabsContent value="Historial">
          {result.history.length === 0 && <p>Aún no hay eventos.</p>}
          {result.history.map((row, i) => (
            <p key={i} className="break-words border-b py-3">
              {formatFechaHoraTexto(row.created_at)} · {label(row.action)} · {row.event_id ?? row.actor}{" "}
              {row.reason}
            </p>
          ))}
        </TabsContent>
        <TabsContent value="Conciliación">
          <Reconciliation org={org} />
        </TabsContent>
      </Tabs>
      {["Movimientos", "Historial"].includes(tab) && total > 50 && (
        <div className="flex items-center gap-3">
          <Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Anterior</Button>
          Página {page + 1} de {Math.ceil(total / 50)}
          <Button variant="outline" disabled={(page + 1) * 50 >= total} onClick={() => setPage(page + 1)}>
            Siguiente
          </Button>
        </div>
      )}
    </div>
  );
}

function Feedback({ run }: { run: BridgeRun }) {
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

function ConnectionSummary({ link, total, canManage, run }: {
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
