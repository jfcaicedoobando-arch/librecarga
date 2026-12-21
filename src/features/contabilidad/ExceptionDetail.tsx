import { SectionHeading } from "@/components/shared/SectionHeading";
import { useState } from "react";
import { Link } from "react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { esUuid } from "@/lib/esUuid";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { bridgeKeys } from "./queryKeys";
import { bridge, label } from "./bridge";
import { type CaseHistory, type CaseOwner, type CaseRow, selectStyle, stages } from "./exceptionTypes";

const actions: Record<string, string> = {
  assign: "Asignó el caso", take: "Tomó el caso", unassign: "Quitó al responsable",
  work: "Inició la corrección", verify: "Solicitó comprobación", reopen: "Reabrió el caso",
};

function History({ org, id }: { org: string; id: string }) {
  const [page, setPage] = useState(0);
  const { data, error } = useQuery({
    queryKey: bridgeKeys.caseHistory(org, id, page),
    queryFn: () => bridge<CaseHistory>(org, "exception-history", { id, page }),
    retry: false, refetchInterval: 60000,
  });
  if (error) return <p role="alert">{error.message}</p>;
  if (!data) return <p role="status">Cargando bitácora…</p>;
  return <section aria-label="Bitácora de seguimiento">
    <SectionHeading as="h3">Actividad de todas las versiones</SectionHeading>
    <ol className="divide-y">
      {data.rows.map(entry => <li className="py-2" key={entry.eventId + ":" + entry.revision}>
        {formatFechaHoraTexto(entry.createdAt)} · v{entry.version} · {entry.actorName || "Sistema"}
        {" · "}{actions[entry.action] || label(entry.action)}
        {entry.ownerName && <> · A cargo de {entry.ownerName}</>}
        {" · "}{stages[entry.stage]}
      </li>)}
    </ol>
    {!data.total && <p>Sin actividad registrada.</p>}
    {page > 0 && <Button variant="ghost" onClick={() => setPage(page-1)}>Más recientes</Button>}
    {(page+1)*data.pageSize < data.total && <Button variant="ghost" onClick={() => setPage(page+1)}>Más antiguas</Button>}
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
  return <>
    <fieldset disabled={mutation.isPending} className="flex min-w-0 flex-wrap items-end gap-2">
      <legend className="sr-only">Seguimiento de la corrección</legend>
      {manage && <>
        {userId !== row.ownerId && <Button size="sm" variant="outline" onClick={() => mutate("take")}>Tomar caso</Button>}
        {candidates.length > 0 && <>
          <label className="w-full min-w-0 sm:w-60">Asignar a
            <select className={selectStyle} value={owner} onChange={e => select({ owner: e.target.value, revision: row.revision })}>
              <option value="">Elige responsable</option>
              {candidates.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
          </label>
          <Button size="sm" disabled={!owner} onClick={() => mutate("assign")}>Asignar</Button>
        </>}
        {row.ownerId && <Button size="sm" variant="ghost" onClick={() => mutate("unassign")}>Quitar responsable</Button>}
      </>}
      {row.ownerId && row.stage === "open" && <Button size="sm" onClick={() => mutate("work")}>Iniciar</Button>}
      {row.stage === "working" && <Button size="sm" onClick={() => mutate("verify")}>Listo para comprobar</Button>}
      {row.stage === "verify" && <Button size="sm" variant="outline" onClick={() => mutate("reopen")}>Reabrir</Button>}
    </fieldset>
    {mutation.error && <p role="alert">{mutation.error.message}</p>}
    {mutation.isSuccess && <p role="status">Seguimiento actualizado.</p>}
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
