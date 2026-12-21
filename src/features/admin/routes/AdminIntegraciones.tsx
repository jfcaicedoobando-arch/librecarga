import { useState } from "react";
import { useSearchParams } from "react-router";
import { SectionHeading } from "@/components/shared/SectionHeading";
import { Cable, RefreshCw } from "lucide-react";
import { KpiCard } from "@/components/shared/KpiCard";
import { PageContainer } from "@/components/shared/PageContainer";
import { PageHeader } from "@/components/shared/PageHeader";
import SearchInput from "@/components/shared/SearchInput";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useDebounce, useDocumentTitle } from "@/hooks/shared";
import { useOrganization } from "@/lib/contexts/OrganizationContext";
import { formatFechaHoraTexto } from "@/lib/formatters";
import { useAdminIntegrations } from "../hooks/useAdminIntegrations";
import { IntegrationDetail } from "../components/IntegrationDetail";
import { IntegrationStatus } from "../components/IntegrationStatus";

const filters = {
  all: "Todos los estados",
  error: "Con incidencias",
  active: "Activas",
  paused: "Pausadas por el cliente",
  suspended: "Suspendidas",
  revoked: "Revocadas",
  connecting: "Sin vincular",
};

export default function AdminIntegraciones() {
  useDocumentTitle("Integraciones · LibrePaq");
  const { loading } = useOrganization();
  // Al restaurar la sesión, org_scope puede cambiar el contexto y descartar
  // una respuesta válida. Esperar también antes de abrir un detalle por URL.
  if (loading) return <PageContainer><p role="status">Consultando integraciones…</p></PageContainer>;
  return <IntegrationsPanel />;
}

function IntegrationsPanel() {
  const [params, setParams] = useSearchParams();
  const org = params.get("org");
  const [term, setTerm] = useState("");
  const search = useDebounce(term.trim(), 300);
  const [filter, setFilter] = useState("all");
  const [page, setPage] = useState(0);
  const q = useAdminIntegrations(search, filter, page);
  const summary = q.data?.summary;
  const total = q.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / 25));
  return (
    <PageContainer>
      <PageHeader
        icon={<Cable className="h-6 w-6 text-primary" />}
        title="Integraciones"
        description="Estado de las conexiones con LibrePaq. La sincronización se comprueba cada cinco minutos."
        actions={
          <Button variant="outline" disabled={q.isFetching} onClick={() => void q.refetch()}>
            <RefreshCw aria-hidden className="mr-2 h-4 w-4" /> Actualizar
          </Button>
        }
      />
      <div className="flex flex-col gap-2 sm:flex-row">
        <SearchInput
          className="min-w-0 flex-1"
          placeholder="Buscar organización o RFC…"
          aria-label="Buscar organización o RFC"
          value={term}
          onChange={value => { setTerm(value.slice(0, 120)); setPage(0); }}
        />
        <Select value={filter} onValueChange={value => { setFilter(value); setPage(0); }}>
          <SelectTrigger className="w-full sm:w-64" aria-label="Filtrar por estado">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(filters).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {q.isPending && <p role="status">Consultando integraciones…</p>}
      {q.error && <p role="alert">{q.error.message}</p>}
      {q.isSuccess && summary && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
            <KpiCard label="Vinculadas" value={summary.linked} />
            <KpiCard label="Activas" value={summary.active} variant="success" />
            <KpiCard label="Pausadas" value={summary.paused} />
            <KpiCard label="Suspendidas" value={summary.suspended} variant="warning" />
            <KpiCard label="Con incidencias" value={summary.errors} variant={summary.errors ? "destructive" : "default"} />
            <KpiCard label="En cola" value={summary.queued} variant="info" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-body">
            <SectionHeading>Directorio de integraciones ({total})</SectionHeading>
            <p className="text-muted-foreground">
              Última sincronización exitosa · {formatFechaHoraTexto(summary.lastSuccessAt)}
            </p>
          </div>
          {!q.data.rows.length && <p role="status">Sin conexiones para esta búsqueda.</p>}
          {!!q.data.rows.length && (
            <ul className="divide-y rounded-lg border bg-card">
              {q.data.rows.map(item => (
                <li key={item.org} className="grid min-w-0 items-center gap-3 p-4 text-body sm:grid-cols-2 lg:grid-cols-5">
                  <div className="min-w-0 break-words">
                    <SectionHeading as="h3" variant="subsection">{item.name}</SectionHeading>
                    <span className="font-mono text-muted-foreground">{item.rfc}</span>
                  </div>
                  <IntegrationStatus item={item} />
                  <div>
                    <p className="text-muted-foreground">Último contacto</p>
                    <p>{formatFechaHoraTexto(item.lastContactAt)}</p>
                  </div>
                  <div className="tabular-nums">
                    <p>En cola · {item.queued}</p>
                    <p>Fallidos · {item.failed}</p>
                  </div>
                  <Button
                    variant="outline"
                    className="sm:justify-self-end"
                    aria-label={"Ver integración de " + item.name}
                    onClick={() => setParams({ org: item.org })}
                  >
                    Ver integración
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {(pages > 1 || page > 0) && (
            <nav aria-label="Páginas de integraciones" className="flex flex-wrap items-center justify-end gap-2 text-body">
              <Button variant="outline" disabled={!page} onClick={() => setPage(Math.max(0, Math.min(page - 1, pages - 1)))}>
                Anterior
              </Button>
              Página {page + 1} de {pages}
              <Button variant="outline" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Siguiente</Button>
            </nav>
          )}
        </>
      )}
      {org && <IntegrationDetail key={org} org={org} close={() => setParams({}, { replace: true })} />}
    </PageContainer>
  );
}
