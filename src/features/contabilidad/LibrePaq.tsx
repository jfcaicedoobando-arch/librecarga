import { useState } from "react";
import { useMutation, useQuery, useQueryClient, type UseMutationResult } from "@tanstack/react-query";
import { Building2, History } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import PaginationControls from "@/components/shared/PaginationControls";
import { PageSkeleton } from "@/components/shared/skeletons";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { useDocumentTitle } from "@/hooks/shared/useDocumentTitle";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { bridge, type BridgeAction, label, type Overview, requiresConnection } from "./bridge";
import { BridgeError, Navigation } from "./BridgeNavigation";
import { Equivalences, Movements } from "./BridgePanels";
import { ConnectionSummary, Feedback } from "./BridgeStatus";
import { bridgeKeys } from "./queryKeys";
import { Reconciliation } from "./Reconciliation";
import { Settings } from "./Settings";

const PAGE_SIZE = 50;

export default function LibrePaq() {
  useDocumentTitle("Contabilidad · LibrePaq");
  const { organizationId } = useOrgActiva();
  return (
    <PageContainer>
      <PageHeader
        title="Contabilidad · LibrePaq"
        description="Sincronización de documentos, pagos y saldos para revisión contable."
      />
      {organizationId ? (
        <CompanyBridge key={organizationId} org={organizationId} />
      ) : (
        <EmptyStateInline
          icon={Building2}
          message="Selecciona una organización."
          hint="Elige una empresa activa para revisar su vinculación contable."
        />
      )}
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
  if (!result) return <PageSkeleton />;
  const link = result.link;
  const connected = link && ["paused", "active"].includes(link.state);
  const visibleTab = !connected && requiresConnection(tab) ? "Configuración" : tab;
  const busy = run.isPending;
  const total = tab === "Historial" ? result.historyTotal : result.total;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-4">
      {connected && (
        <ConnectionSummary link={link} total={result.total} canManage={result.canManage} run={run} />
      )}
      <Feedback run={run} />
      <Tabs value={visibleTab} onValueChange={setTab} className="space-y-4">
        <Navigation connected={!!connected} activeValue={visibleTab} />
        <TabsContent value="Configuración" className="max-w-xl space-y-4">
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
          <Card>
            <CardContent className="p-0">
              {result.history.length === 0 ? (
                <EmptyStateInline
                  icon={History}
                  message="Aún no hay eventos."
                  hint="El historial de cambios y sincronizaciones se registrará aquí."
                />
              ) : (
                <div className="divide-y">
                  {result.history.map((row, i) => (
                    <p key={i} className="break-words p-4 text-body-sm">
                      <span className="tabular-nums text-muted-foreground">{formatFechaHoraTexto(row.created_at)}</span>
                      {" · "}
                      <span className="font-medium">{label(row.action)}</span>
                      {" · "}
                      {row.event_id ?? row.actor}
                      {row.reason ? ` · ${row.reason}` : ""}
                    </p>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="Conciliación">
          <Reconciliation org={org} />
        </TabsContent>
      </Tabs>
      {["Movimientos", "Historial"].includes(tab) && total > PAGE_SIZE && (
        <Card>
          <PaginationControls
            page={page}
            totalPages={totalPages}
            onPageChange={setPage}
            pageSize={PAGE_SIZE}
            total={total}
          />
        </Card>
      )}
    </div>
  );
}
