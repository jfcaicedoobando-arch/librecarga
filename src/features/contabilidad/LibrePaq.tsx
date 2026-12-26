import { formatDate, formatFechaHoraTexto } from "@/lib/formatters";
import { Equivalences } from "./Equivalences";
import { bridgeKeys } from "./queryKeys";
import { BridgeView, useBridgeField, useBridgeScope } from "./useBridgeView";
import { BridgeReviewScope } from "./BridgeReview";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { FreshnessBadge } from "@/components/shared/FreshnessBadge";
import { useSearchParams } from "react-router";
import { esUuid } from "@/lib/esUuid";
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import { Button } from "@/components/ui/button";
import { BridgeError, Navigation } from "./BridgeNavigation";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { bridge, isLinked, type BridgeAction, type HistoryPreview, label, type Overview, requiresConnection } from "./bridge";
import { ConnectionSummary, Feedback } from "./BridgeStatus";
import { Reconciliation } from "./Reconciliation";
import { Settings } from "./Settings";
import { SingleEvent, BatchStatus, BridgePager } from "./BridgeEvent";
import { Movements } from "./BridgePanels";
import { Exceptions } from "./Exceptions";

export default function LibrePaq() {
  useDocumentTitle("Contabilidad · LibrePaq");
  const { organizationId } = useOrgActiva();
  const [params] = useSearchParams();
  const view = useBridgeScope(organizationId ?? "");
  const id = params.get("evento");
  const eventId = id && esUuid(id) ? id : null;
  return (
    <PageContainer>
      <PageHeader
        title="Contabilidad · LibrePaq"
        description={eventId ? "Consulta del movimiento seleccionado." : "Sincronización de documentos, pagos y saldos para revisión contable."}
      />
      {organizationId
        ? <BridgeView.Provider value={view}>
            <CompanyBridge key={organizationId + eventId} org={organizationId} eventId={eventId} />
          </BridgeView.Provider>
        : <p>Selecciona una organización.</p>}
    </PageContainer>
  );
}

function useBridgePages(eventId: string | null) {
  const [movementPage, setMovementPage] = useBridgeField("movementPage", 0);
  const [historyPage, setHistoryPage] = useBridgeField("historyPage", 0);
  const [batchOnly, setBatchOnly] = useBridgeField("batchOnly", false);
  const [search] = useSearchParams();
  const [tab, setTab] = useBridgeField<string>("tab", eventId || search.get("seccion") === "movimientos" ? "Movimientos" : "Configuración");
  const history = tab === "Historial";
  const page = history ? historyPage : movementPage;
  const setPage = history ? setHistoryPage : setMovementPage;
  const pages = {
    page: tab === "Movimientos" ? movementPage : 0,
    historyPage: history ? historyPage : 0,
    batchOnly: tab === "Movimientos" && batchOnly,
  };
  const reset = () => {
    setMovementPage(0);
    setHistoryPage(0);
  };
  return { tab, setTab, page, setPage, pages, reset, setBatchOnly };
}

type BridgeRequest = { action: BridgeAction; options?: Record<string, unknown> };
type BridgeResponse = { count?: number; delivered?: number; failed?: number; outstanding?: number; queued?: boolean }
  & Partial<Pick<HistoryPreview, "month" | "newEvents" | "deferred">>;
export type BridgeRun = Pick<UseMutationResult<BridgeResponse, Error, BridgeRequest>, "mutate" | "isPending" | "error" | "data">;

function movementState(link: Overview["link"], fetching: boolean, pending: boolean) {
  const pilotStart = isLinked(link) && link.conciliacion_2027 ? link.cutoff : undefined;
  return { paused: link?.state === "paused", checking: fetching || pending, pilotStart };
}

function currentTab(connected: boolean, tab: string) {
  return !connected && requiresConnection(tab) ? "Configuración" : tab;
}

function CompanyBridge({ org, eventId }: { org: string; eventId: string | null }) {
  const { tab, setTab, page, setPage, pages, reset, setBatchOnly } = useBridgePages(eventId);
  const queries = useQueryClient();
  const statusKey = bridgeKeys.status(org, pages.page, pages.historyPage, pages.batchOnly);
  const overview = useQuery({
    queryKey: statusKey,
    queryFn: () => bridge<Overview>(org, "status", pages),
    refetchInterval: 60_000,
    retry: false,
  });
  const run = useMutation({
    mutationFn: ({ action, options }: BridgeRequest) => bridge<BridgeResponse>(org, action, options),
    onSuccess: async (_, variables) => {
      reset();
      if (variables.action === "seed" || variables.action === "seed-month") {
        setBatchOnly(variables.action === "seed-month");
        setTab("Movimientos");
      }
      await queries.invalidateQueries({ queryKey: bridgeKeys.all(org) });
    },
    // La sincronización puede guardar una revocación antes de devolver un 409.
    // Releer el estado sin asumir que una falla transitoria rompió el vínculo.
    onError: () => queries.invalidateQueries({ queryKey: statusKey }),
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
  const connected = isLinked(link);
  const visibleTab = currentTab(connected, tab);
  const busy = run.isPending;
  const { paused, checking, pilotStart } = movementState(link, overview.isFetching, busy);
  const total = tab === "Historial" ? result.historyTotal : result.total;
  if (eventId) return <SingleEvent org={org} eventId={eventId} link={link} pilotStart={pilotStart} />;
  return (
    <BridgeReviewScope pilotStart={pilotStart}>
      {connected && visibleTab === "Configuración" && (
        <ConnectionSummary key={[link.state, link.cutoff, link.history_month, link.suspended, link.remote_suspended].join("-")} link={link} total={result.total} batchOnly={result.batchOnly} canManage={result.canManage} run={run} />
      )}
      <div className="flex flex-wrap items-center gap-x-2 text-body-sm text-muted-foreground">
        <span>Estado de la integración</span>
        <FreshnessBadge updatedAt={overview.dataUpdatedAt} isFetching={checking}
          onRefresh={() => void overview.refetch()} />
      </div>
      <Feedback run={run} />
      <Tabs value={visibleTab} onValueChange={setTab}>
        <Navigation connected={!!connected} />
        <TabsContent value="Configuración" className="max-w-xl space-y-4 pt-4">
          <Settings key={link?.state} org={org} result={result} busy={busy} run={run} />
        </TabsContent>
        <TabsContent value="Equivalencias">
          <Equivalences org={org} />
        </TabsContent>
        <TabsContent value="Movimientos">
          {connected && <BatchStatus result={result} link={link} />}
          {connected && link.history_month && (
            <Button
              variant="outline"
              className="mb-3"
              onClick={() => {
                setPage(0);
                setBatchOnly(!result.batchOnly);
              }}
            >
              {result.batchOnly ? "Ver todos los movimientos" : "Ver solo el lote mensual"}
            </Button>
          )}
          <Movements
            org={org}
            events={result.events}
            batchOnly={result.batchOnly}
            paused={paused}
            connected={connected}
            busy={busy || !connected}
            retry={(id) => run.mutate({ action: "retry", options: { id } })}
          />
        </TabsContent>
        <TabsContent value="Excepciones">
          <Exceptions org={org} />
        </TabsContent>
        <TabsContent value="Historial">
          {result.history.length === 0 && <EmptyStateInline message="Aún no hay eventos." />}
          {result.history.map((row) => (
            <p key={`${row.created_at}-${row.action}-${row.event_id ?? row.actor ?? ""}-${row.reason ?? ""}`} className="break-words border-b py-3 tabular-nums">
              {formatFechaHoraTexto(row.created_at)} · {label(row.action)} · <span className="font-mono">{row.event_id ?? row.actor}</span>{" "}
              {row.action === "history_month" && row.reason ? formatDate(row.reason, "MMMM yyyy") : row.reason}
            </p>
          ))}
        </TabsContent>
        <TabsContent value="Conciliación">
          <Reconciliation org={org} cutoff={link?.cutoff} />
        </TabsContent>
      </Tabs>
      <BridgePager tab={tab} total={total} page={page} setPage={setPage} />
    </BridgeReviewScope>
  );
}
