import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { useAuth } from "@/lib/contexts/AuthContext";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { esUuid } from "@/lib/esUuid";
import { bridge, label } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { diagnosis, type Inspection } from "./diagnosis";

type Props = { id: string; kind: "sale" | "purchase" };

export function InvoiceStatus(props: Props) {
  const { role, effectiveRole } = useAuth();
  const { organizationId, loading } = useOrganization();
  if (loading || !organizationId || role === "super_admin" || !esUuid(props.id) ||
      !["admin","admin_org","contador"].includes(effectiveRole ?? "")) return null;
  return <InspectionPanel {...props} org={organizationId} />;
}

function InspectionPanel({ id, kind, org }: Props & { org: string }) {
  const query = useQuery({
    queryKey: bridgeKeys.invoice(org,kind,id),
    queryFn: () => bridge<Inspection>(org,kind,{id}),
    retry: false, staleTime: 0, refetchOnWindowFocus: true,
  });
  if (query.isError) return <p role="status" className="text-sm text-muted-foreground">
    No pudimos consultar el estado contable. <button type="button" className="underline" onClick={() => void query.refetch()}>Volver a consultar</button>
  </p>;
  if (!query.data?.linked) return null;
  if (query.data.draftIssue) return <p role="status" className="mb-3 rounded-md border border-warning/60 p-3 text-sm">
    <strong>Revisión previa de LibrePaq</strong> · {query.data.draftIssue}
  </p>;
  if (!query.data.events.length) return null;
  const events = query.data.events;
  const invoices = events.filter(row=>row.kind===kind);
  const related = events.filter(row=>row.kind!==kind);
  const rows = (list: typeof events) => list.map(item => {
    const next = diagnosis(item);
    return <div key={item.kind+":"+item.source} className="space-y-1 break-words py-1">
      <div className="flex flex-wrap items-baseline gap-x-3">
        <strong>{label(item.kind)} · {item.status ? label(item.status) : "Sin envío"}</strong>
        {item.kind!==kind && <span>{item.reference}</span>}
        {item.polizaId && <span>Póliza {item.polizaId}</span>}
        {item.id && <Link className="text-primary underline" to={`/contabilidad/librepaq?evento=${item.id}`}>Ver movimiento</Link>}
      </div>
      {next && <p>{next}</p>}
    </div>;
  });
  return <section aria-label="Estado contable en LibrePaq" className="mb-3 rounded-md border bg-muted/30 px-4 py-2 text-sm">
    <div className="flex flex-wrap justify-between gap-2"><span className="font-medium">LibrePaq</span>
      <button type="button" className="text-primary underline" disabled={query.isFetching} onClick={()=>void query.refetch()}>
        {query.isFetching ? "Consultando…" : "Actualizar estado"}</button>
    </div>
    {rows(invoices)}
    {!!related.length && <details><summary className="cursor-pointer">Pagos y complementos ({related.length})</summary>{rows(related)}</details>}
  </section>;
}
