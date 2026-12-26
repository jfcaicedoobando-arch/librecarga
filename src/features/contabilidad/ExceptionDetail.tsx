import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { esUuid } from "@/lib/esUuid";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { bridge, label } from "./bridge";
import { type CaseHistory, type CaseOwner, type CaseRow, stages } from "./exceptionTypes";
import { bridgeKeys } from "./queryKeys";

const SIN_ELEGIR = "__none__";

const actions: Record<string, string> = {
  assign: "Asignó el caso", take: "Tomó el caso", unassign: "Quitó al responsable",
  work: "Inició la corrección", verify: "Solicitó comprobación", reopen: "Reabrió el caso",
};

function History({ org, id }: { org: string; id: string }) {
  const [page, setPage] = useState(0);
  const { data, error, refetch, isFetching } = useQuery({
    queryKey: bridgeKeys.caseHistory(org, id, page),
    queryFn: () => bridge<CaseHistory>(org, "exception-history", { id, page }),
    retry: false, refetchInterval: 60000,
  });
  if (error) return <ErrorStateInline message={error.message} onRetry={() => void refetch()} retrying={isFetching} />;
  if (!data) return <CardSkeleton lines={3} showHeader={false} />;
  return <section aria-label="Bitácora de seguimiento" className="space-y-2">
    <SectionHeading as="h3">Actividad de todas las versiones</SectionHeading>
    <ol className="divide-y text-body-sm">
      {data.rows.map(entry => <li className="py-2" key={entry.eventId + ":" + entry.revision}>
        <span className="tabular-nums">{formatFechaHoraTexto(entry.createdAt)}</span> · v{entry.version} · {entry.actorName || "Sistema"}
        {" · "}{actions[entry.action] || label(entry.action)}
        {entry.ownerName && <> · A cargo de {entry.ownerName}</>}
        {" · "}{stages[entry.stage]}
      </li>)}
    </ol>
    {!data.total && <EmptyStateInline message="Sin actividad registrada." />}
    {(page > 0 || (page + 1) * data.pageSize < data.total) && (
      <div className="flex flex-wrap gap-2">
        {page > 0 && <Button variant="ghost" onClick={() => setPage(page - 1)}>Más recientes</Button>}
        {(page + 1) * data.pageSize < data.total && <Button variant="ghost" onClick={() => setPage(page + 1)}>Más antiguas</Button>}
      </div>
    )}
  </section>;
}

type Props = { org: string; row: CaseRow; manage: boolean; owners: CaseOwner[]; userId: string };
function Controls({ org, row, manage, owners, userId }: Props) {
  const [selected, select] = useState({ owner: "", revision: row.revision });
  const client = useQueryClient();
  const mutation = useMutation({
    mutationFn: (operation: string) => bridge(org, "exception-action", {
      id: row.id, revision: row.revision, operation, ...(operation === "assign" && { owner: selected.owner }),
    }),
    retry: false,
    onSettled: () => client.invalidateQueries({ queryKey: bridgeKeys.all(org) }),
  });
  const candidates = owners.filter(o => o.id !== row.ownerId && o.id !== userId &&
    (["admin", "admin_org", "contador"].includes(o.role) || (row.area === "operaciones" && row.shipmentId)));
  const owner = selected.revision === row.revision && candidates.some(o => o.id === selected.owner)
    ? selected.owner : "";
  const { mutate } = mutation;
  const selectId = `exc-assign-${row.id}`;
  return <>
    <fieldset disabled={mutation.isPending} className="flex min-w-0 flex-wrap items-end gap-2">
      <legend className="sr-only">Seguimiento de la corrección</legend>
      {manage && <>
        {userId !== row.ownerId && <Button size="sm" variant="outline" onClick={() => mutate("take")}>Tomar caso</Button>}
        {candidates.length > 0 && <>
          <div className="w-full min-w-0 space-y-1 sm:w-60">
            <Label htmlFor={selectId}>Asignar a</Label>
            <Select
              value={owner || SIN_ELEGIR}
              onValueChange={v => select({ owner: v === SIN_ELEGIR ? "" : v, revision: row.revision })}
            >
              <SelectTrigger id={selectId}><SelectValue placeholder="Elige responsable" /></SelectTrigger>
              <SelectContent>
                <SelectItem value={SIN_ELEGIR}>Elige responsable</SelectItem>
                {candidates.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" disabled={!owner} onClick={() => mutate("assign")}>Asignar</Button>
        </>}
        {row.ownerId && <Button size="sm" variant="ghost" onClick={() => mutate("unassign")}>Quitar responsable</Button>}
      </>}
      {row.ownerId && row.stage === "open" && <Button size="sm" onClick={() => mutate("work")}>Iniciar</Button>}
      {row.stage === "working" && <Button size="sm" onClick={() => mutate("verify")}>Listo para comprobar</Button>}
      {row.stage === "verify" && <Button size="sm" variant="outline" onClick={() => mutate("reopen")}>Reabrir</Button>}
    </fieldset>
    {mutation.error && (
      <Alert variant="destructive">
        <AlertCircle className="size-4" aria-hidden />
        <AlertDescription>{mutation.error.message}</AlertDescription>
      </Alert>
    )}
    {mutation.isSuccess && (
      <Alert variant="success" role="status">
        <CheckCircle2 className="size-4" aria-hidden />
        <AlertDescription>Seguimiento actualizado.</AlertDescription>
      </Alert>
    )}
  </>;
}

function OriginLinks({ row: { id, shipmentId, kind, source }, manage }: Props) {
  return <div className="flex flex-wrap items-center gap-3 text-primary underline">
      {manage && <Link to={`/contabilidad/librepaq?evento=${id}`}>Ver movimiento</Link>}
      {manage && source && esUuid(source) && kind === "sale" && <Link to={`/facturacion/${source}`}>Abrir factura de venta</Link>}
      {manage && source && esUuid(source) && kind === "purchase" &&
        <Link to={`/compras/facturas/${source}`}>Abrir factura de proveedor</Link>}
      {shipmentId && esUuid(shipmentId) && <Link to={`/embarques/${shipmentId}`}>Abrir expediente</Link>}
    </div>;
}

export function ExceptionDetail(props: Props) {
  const { org, row: { id, stage }, manage } = props;
  const [visible, show] = useState(false);
  return <div className="space-y-3">
    <OriginLinks {...props} />
    {stage !== "closed" && <Controls {...props} />}
    {manage && <Button size="sm" variant="outline" aria-expanded={visible} onClick={() => show(!visible)}>
      {visible ? "Ocultar bitácora" : "Ver bitácora"}
    </Button>}
    {manage && visible && <History org={org} id={id} />}
  </div>;
}
