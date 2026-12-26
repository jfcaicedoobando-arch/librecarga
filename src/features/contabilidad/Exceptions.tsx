import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { EmptyStateInline } from "@/components/empty/EmptyStateInline";
import { ErrorStateInline } from "@/components/empty/ErrorStateInline";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { CardSkeleton } from "@/components/shared/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useOrgActiva } from "@/hooks/shared/useOrgActiva";
import { bridge, label } from "./bridge";
import { ExceptionDetail } from "./ExceptionDetail";
import { areas, type CaseOwner, type CasePage, stages } from "./exceptionTypes";
import { bridgeKeys } from "./queryKeys";
import { useBridgeField } from "./useBridgeView";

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
      <div className="space-y-1">
        <Label htmlFor="exc-area">Área</Label>
        <Select value={filters.area} onValueChange={v => set({ area: v })}>
          <SelectTrigger id="exc-area"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas las áreas</SelectItem>
            {Object.entries(areas).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="exc-owner">Responsable</Label>
        <Select value={filters.owner} onValueChange={v => set({ owner: v })}>
          <SelectTrigger id="exc-owner"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos</SelectItem>
            <SelectItem value="mine">Mis pendientes</SelectItem>
            <SelectItem value="none">Sin asignar</SelectItem>
            {owners.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1">
        <Label htmlFor="exc-stage">Seguimiento</Label>
        <Select value={filters.stage} onValueChange={v => set({ stage: v })}>
          <SelectTrigger id="exc-stage"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todos los pendientes</SelectItem>
            {Object.entries(stages).map(([key, name]) => <SelectItem key={key} value={key}>{name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-end gap-1">
        <div className="min-w-0 grow space-y-1">
          <Label htmlFor="exc-search">Referencia o motivo</Label>
          <Input id="exc-search" type="search" maxLength={100} value={text} onChange={e => setText(e.target.value)} />
        </div>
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
    <span className="tabular-nums">{total}</span> {total === 1 ? "caso" : "casos"} · El seguimiento no cambia el movimiento.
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
        <Button variant="outline" size="sm" loading={query.isFetching} disabled={query.isFetching} onClick={() => query.refetch()}>
          Actualizar casos
        </Button>
      </div>
      {query.error ? (
        <ErrorStateInline message={query.error.message} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      ) : !data ? (
        <CardSkeleton lines={4} showHeader={false} />
      ) : <>
        {manage && <CaseFilters owners={data.owners} filters={filters} change={change} />}
        <CaseCount total={data.total} />
        <ul className="divide-y" aria-busy={query.isPlaceholderData}>
          {query.isPlaceholderData ? <li><CardSkeleton lines={3} showHeader={false} /></li> : data.rows.map(row => (
            <li key={row.id} data-exception={row.id} className="space-y-2 py-3 text-body-sm [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{row.reference} {manage && <>· {label(row.kind)} · v{row.version}</>}</strong>
                <Badge variant={row.stage === "closed" ? "success" : row.stage === "verify" ? "info" : "secondary"}>
                  {stages[row.stage]}
                </Badge>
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
        {!data.rows.length && <EmptyStateInline message="No hay casos en esta página." />}
        <Pager page={page} total={data.total} size={data.pageSize} change={next => change({ ...filters, page: next })} />
      </>}
    </section>
  );
}

function Pager({ page, total, size, change }: { page: number; total: number; size: number; change: (p: number) => void }) {
  if (!page && total <= size) return null;
  return <div className="flex items-center gap-3">
    <Button variant="outline" disabled={!page} onClick={() => change(page-1)}>Anterior</Button>
    <span aria-live="polite" className="tabular-nums">Página {page+1}</span>
    <Button variant="outline" disabled={(page+1)*size >= total} onClick={() => change(page+1)}>Siguiente</Button>
  </div>;
}
