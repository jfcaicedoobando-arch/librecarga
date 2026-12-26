import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { AlertTriangle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { getSessionCacheGeneration, subscribeSessionCacheGeneration } from "@/lib/auth/sessionCacheRegistry";
import { esUuid } from "@/lib/esUuid";
import { label, polizaDelAcuse } from "./bridge";
import { inspectInvoice, InvoiceReadError } from "./services/bridge";
import { bridgeKeys } from "./queryKeys";
import { diagnosis } from "./diagnosis";

type Props = { id: string; kind: "sale" | "purchase" };
type PanelProps = Props & { org: string; userId: string; role: string };

export function InvoiceStatus(props: Props) {
  const { role, effectiveRole, orgRole, user, loading: authLoading, profileError } = useAuth();
  const { organizationId, loading } = useOrganization();
  if (authLoading || profileError || loading || !organizationId || !user || !esUuid(props.id)) return null;
  if (role === "super_admin" || !effectiveRole || effectiveRole !== orgRole ||
      !["admin", "admin_org", "contador"].includes(effectiveRole)) return null;
  return <InspectionPanel {...props} org={organizationId} userId={user.id} role={effectiveRole} />;
}

function useInvoiceStatus({ id, kind, org, userId, role }: PanelProps) {
  const client = useQueryClient();
  const generation = useSyncExternalStore(subscribeSessionCacheGeneration, getSessionCacheGeneration, getSessionCacheGeneration);
  const queryKey = useMemo(() => [...bridgeKeys.invoice(org, kind, id), userId, role, generation] as const,
    [org, kind, id, userId, role, generation]);

  // TanStack cancela al quitar el último observador. Al salir de la página puede no haber desmontaje.
  useEffect(() => {
    const filter = { queryKey, exact: true };
    const cancel = () => { void client.cancelQueries(filter); };
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) void client.refetchQueries(filter, { cancelRefetch: false });
    };
    window.addEventListener("pagehide", cancel);
    window.addEventListener("pageshow", resume);
    return () => {
      window.removeEventListener("pagehide", cancel);
      window.removeEventListener("pageshow", resume);
    };
  }, [client, queryKey]);

  return useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      try {
        return await inspectInvoice(org, kind, id, signal);
      } catch (error) {
        // Un 403 seguido de un fallo de red tampoco debe recuperar el último acuse.
        if (!signal.aborted && !(error instanceof InvoiceReadError && error.transient)) {
          client.setQueryData(queryKey, null);
        }
        throw error;
      }
    },
    gcTime: 0, meta: { silentError: true },
    retry: false, staleTime: 0, refetchOnWindowFocus: true,
  });
}

function InspectionPanel(props: PanelProps) {
  const query = useInvoiceStatus(props);
  const data = query.data;
  const visible = data?.linked && (data.draftIssue || data.events.length > 0);
  const aviso = query.isError && <p role="status" className="text-body-sm text-muted-foreground">
    {visible ? "No pudimos actualizar el estado contable. Se muestra la última consulta." : "No pudimos consultar el estado contable."}{" "}
    <button type="button" className="inline-flex min-h-11 items-center underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" disabled={query.isFetching} onClick={() => void query.refetch()}>
      Volver a consultar
    </button>
  </p>;
  if (!visible) return aviso;
  if (data.draftIssue) return (
    <>
      {aviso}
      <Alert variant="warning" className="mb-3">
        <AlertTriangle className="size-4" aria-hidden />
        <AlertDescription>
          <strong>Revisión previa de LibrePaq</strong> · {data.draftIssue}
        </AlertDescription>
      </Alert>
    </>
  );
  const { events } = data;
  const { kind } = props;
  const invoices = events.filter(row=>row.kind===kind);
  const related = events.filter(row=>row.kind!==kind);
  const rows = (list: typeof events) => list.map(item => {
    const next = diagnosis(item);
    return <div key={item.kind+":"+item.source} className="space-y-1 break-words py-1">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <strong>{label(item.kind)} · {item.status ? label(item.status) : "Sin envío"}</strong>
        {item.kind!==kind && item.reference && !esUuid(item.reference) && <span className="font-mono">{item.reference}</span>}
        {item.polizaId && <span className="font-mono">{polizaDelAcuse(item.polizaId, item.state === "cancelled")}</span>}
        {item.id && <Link className="inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" to={`/contabilidad/librepaq?evento=${item.id}`}>
          Ver {item.kind === "rep" ? "complemento (REP)" : label(item.kind).toLocaleLowerCase("es-MX")}
        </Link>}
      </div>
      {next && <p>{next}</p>}
    </div>;
  });
  return <section aria-label="Estado contable en LibrePaq" className="mb-3 rounded-md border bg-muted/30 px-4 py-2 text-body-sm">
    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">LibrePaq</span>
      {!aviso && <button type="button" className="inline-flex min-h-11 items-center text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0" disabled={query.isFetching} onClick={()=>void query.refetch()}>
        {query.isFetching ? "Consultando…" : "Actualizar estado"}</button>}
    </div>
    {aviso}
    {rows(invoices)}
    {!!related.length && <details><summary className="flex min-h-11 cursor-pointer items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0">Pagos y complementos ({related.length})</summary>{rows(related)}</details>}
  </section>;
}
