import { SectionHeading } from "@/components/shared/SectionHeading";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { bridge, label } from "./bridge";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField } from "./useBridgeView";
import { ExceptionDetail } from "./ExceptionDetail";
import { areas, type CaseOwner, type CasePage, selectStyle, stages } from "./exceptionTypes";

const initial = { page: 0, search: "", owner: "all", area: "all", stage: "all" };
type Filters = typeof initial;

function CaseFilters({ owners, filters, change }: {
  owners: CaseOwner[]; filters: Filters; change: (value: Filters) => void;
}) {
  const [text, setText] = useState(filters.search);
  const set = (partial: Partial<Filters>) => change({ ...filters, ...partial, page: 0 });
  return (
    <form className="grid gap-3 text-body-sm sm:grid-cols-2 xl:grid-cols-4"
      onSubmit={e => { e.preventDefault(); set({ search: text.trim() }); }}>
      <label>Área
        <select className={selectStyle} value={filters.area} onChange={e => set({ area: e.target.value })}>
          <option value="all">Todas las áreas</option>
          {Object.entries(areas).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <label>Responsable
        <select className={selectStyle} value={filters.owner} onChange={e => set({ owner: e.target.value })}>
          <option value="all">Todos</option>
          <option value="mine">Mis pendientes</option>
          <option value="none">Sin asignar</option>
          {owners.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}
        </select>
      </label>
      <label>Seguimiento
        <select className={selectStyle} value={filters.stage} onChange={e => set({ stage: e.target.value })}>
          <option value="all">Todos los pendientes</option>
          {Object.entries(stages).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
        </select>
      </label>
      <div className="flex items-end gap-1">
        <label className="min-w-0 grow">Referencia o motivo
          <input type="search" className={selectStyle} maxLength={100} value={text} onChange={e => setText(e.target.value)} />
        </label>
        <Button size="sm" type="submit">Buscar</Button>
        <Button size="sm" type="button" variant="ghost" onClick={() => { setText(""); change(initial); }}>Limpiar</Button>
      </div>
    </form>
  );
}

export function AssignedExceptions() {
  const { organizationId } = useOrgActiva();
  return organizationId ? <Exceptions key={organizationId} org={organizationId} assignedOnly /> : null;
}

function CaseCount({ total }: { total: number }) {
  return <p className="text-body-sm text-muted-foreground" role="status">
    {total} {total === 1 ? "caso" : "casos"} · El seguimiento no cambia el movimiento.
    {" "}Se cierra al resolverse o sustituirse la versión.
  </p>;
}

export function Exceptions({ org, assignedOnly = false }: { org: string; assignedOnly?: boolean }) {
  const [filters, set] = useBridgeField("caseFilter", { ...initial, owner: assignedOnly ? "mine" : "all" });
  const [active, expand] = useBridgeField("openCase", "");
  const { page } = filters;
  const query = useQuery({
    queryKey: bridgeKeys.cases(org, assignedOnly, filters),
    queryFn: () => bridge<CasePage>(org, "exceptions", filters),
    placeholderData: (prior, previous) =>
      previous?.queryKey[1] === org && previous.queryKey[3] === assignedOnly ? prior : undefined,
    retry: false, refetchInterval: 60000,
  });
  const { data } = query;
  const empty = !page && !data?.total;
  if (assignedOnly && empty && !query.error) return null;
  const manage = !assignedOnly && !!data?.canManage;
  const change = (next: Filters) => { expand(""); set(next); };
  return (
    <section aria-label="Centro de excepciones" className="space-y-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <SectionHeading>{assignedOnly ? "Mis expedientes por corregir" : "Centro de excepciones"}</SectionHeading>
        <Button variant="outline" size="sm" disabled={query.isFetching} onClick={() => query.refetch()}>Actualizar casos</Button>
      </div>
      {query.error ? <p role="alert">{query.error.message}</p> : !data ? <p role="status">Consultando casos…</p> : <>
        {manage && <CaseFilters owners={data.owners} filters={filters} change={change} />}
        <CaseCount total={data.total} />
        <ul className="divide-y" aria-busy={query.isPlaceholderData}>
          {query.isPlaceholderData ? <li role="status">Consultando casos…</li> : data.rows.map(row => (
            <li key={row.id} data-exception={row.id} className="space-y-2 py-3 text-body-sm [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{row.reference} {manage && <>· {label(row.kind)} · v{row.version}</>}</strong>
                <span className="rounded-md bg-muted px-2 py-1">{stages[row.stage]}</span>
              </div>
              {manage && <p>{areas[row.area]} · {row.ownerName || "Sin asignar"} · {label(row.status)}</p>}
              {manage && row.reason && <p>{row.reason}</p>}
              {row.stage !== "closed" && <p>{row.suggestion}</p>}
              <Button size="sm" variant="outline" aria-expanded={active === row.id}
                onClick={() => expand(active === row.id ? "" : row.id)}>
                {active === row.id ? "Ocultar detalle" : "Gestionar caso"}
              </Button>
              {active === row.id && <ExceptionDetail org={org} row={row} manage={manage}
                owners={data.owners} userId={data.userId} />}
            </li>
          ))}
        </ul>
        {!data.rows.length && <p>No hay casos en esta página.</p>}
        <Pager page={page} total={data.total} size={data.pageSize} change={next => change({ ...filters, page: next })} />
      </>}
    </section>
  );
}

function Pager({ page, total, size, change }: { page: number; total: number; size: number; change: (p: number) => void }) {
  if (!page && total <= size) return null;
  return <div className="flex items-center gap-3">
    <Button variant="outline" disabled={!page} onClick={() => change(page-1)}>Anterior</Button>
    <span aria-live="polite">Página {page+1}</span>
    <Button variant="outline" disabled={(page+1)*size >= total} onClick={() => change(page+1)}>Siguiente</Button>
  </div>;
}
